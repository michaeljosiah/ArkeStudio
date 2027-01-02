import { GlobalConversationEntry } from "./global-chat.js";
import { useConversationPresentation, useConversationState, useGlobalChat, useConversationNavigationGuard } from "./global-chat-context.js";
import { chatSurfaceForPage } from "../lib/global-chat.js";
import { useClientRender } from "./production-studio-context.js";
import { ProductionStudio } from "./production-studio.js";
import { StudioCanvasPress, StudioCard, StudioShow, StudioSidebar, StudioToggle } from "./production-studio-context.js";
import { FrameRunReport, ConversationFrameRunCard } from "./conversation-frame-run-card.js";
import { StagePlayblastReceipt } from "./production-stage-card.js";
import { TimelineCardHistory } from "./timeline-card-history.js";
import { ProductionCardBody } from "./production-card-body.js";
import { GenerationReferences, GenerationResults, GenerationStoryboard } from "./generation-card-body.js";
import { ProductionExportReceipt } from "./production-export-card.js";
import { TakeComparisonCard, takeReviewLabels } from "./take-comparison-card.js";
import { ConversationActionGroup } from "./conversation-action-group.js";
import { ChapterWordCounts } from "./chapter-word-counts.js";
import { shortDateTime, sizeMb } from "../lib/format.js";
import { appliedWithoutAsking, CARD_WAITS_ON_EARLIER_CARD, CHAPTER_WORD_COUNT_LABEL, measuredChapterWords, worldChatTextRefusal } from "@arke-studio/contracts";
import { ProductionPlanCardView } from "./production-plan-card.js";
import { ProductionSetupOutline } from "./production-setup-outline.js";
import { HumanDecisionCardView } from "./human-decision-card.js";
import { effectCompositeReplacesAction } from "../lib/editor-effect-proposal-presentation.js";
import { useEffectReviewNavigation } from "../screens/editor-effect-review.js";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import type {
  ConversationActionCard,
  FrameRunState,
  StagedProposal,
  WorldChatContext,
  WorldChatPoint,
  WorldChatStatus,
  WorldChatSubject,
  WorldChatWorkspace,
} from "@arke-studio/contracts";
import { CODEX_IMAGE_PLAN_LABEL, formatMicroUsd, providerCreditsLabel, usesCodexImagePlan, findHarnessModel, harnessModelManifestEntry, harnessModelReference, modelProviderInfo, proposalDecisionOf, isRemoteHostConversationAction } from "@arke-studio/contracts";
import { isRemoteSession } from "../lib/remote-session.js";
import { OnYourPC } from "./on-your-pc.js";
import { Composer } from "./composer.js";
import { useConversationInputs } from "./conversation-inputs.js";
import { HeldBar } from "./held-bar.js";
import { PageSheet } from "./page-sheet.js";
import { ResponsiveSheet } from "./responsive-sheet.js";
import { PHONE_QUERY, useCompact, useMediaQuery, usePhone } from "../lib/media-query.js";
import { attachHostFiles, worldChatAttachTarget, useWorldChatRefusals } from "../lib/store.js";
import { ComicMakeCardBody } from "./comic-make-card.js";
import {
  cancelWorldChat,
  createWorldChat,
  decideConversationAction,
  listHarnessModels,
  rejectWorldChatPoint,
  restoreBible,
  saveWorldChatPoint,
  openWorldChat,
  openWorldChatMedia,
  retryWorldChatTurn,
  sendWorldChat,
  askWorldChatSendStatus,
  subscribeWorldChatSendResults,
  worldChatSendResult,
  worldChatSendAnswer,
  setProductionModel,
  subscribeWorldChatMediaOpened,
  subscribeConversationActionDecision,
  useStore,
  useWorldChatProgress,
  useWorldChatWrapUpRefusal,
  worldChatAttachFiles,
  promoteWorldChatAttachment,
  wrapUpWorldChat,
} from "../lib/store.js";
import { productionModel, productionVariants } from "./dispatch-bar.js";
import { HarnessModelStatus, harnessModelsNeedAWord, languageChoiceReason, writingAgentModel } from "./harness-models.js";
import { ModelChip } from "./model-chip.js";
import { Working } from "./working.js";
import { ConnectedProposalPanel } from "../domain/connected.js";
import { ProposalReviewFields } from "../domain/domain.js";
import { Button, IconButton, cx } from "./ui.js";
import { Film, Pin, ChevronLeft, ChevronDown, ChevronUp, Sparkle, X } from "./icons.js";
import { ARKE_HALF_QUERY } from "../lib/arke-half.js";
import { ReplyRead } from "./read-aloud.js";
import { useReadReplies } from "./read-replies.js";
import { ConversationReply } from "./conversation-reply.js";
import { ConversationAttachments } from "./conversation-attachments.js";
import { omitAttachment, useOmittedAttachments } from "../lib/omitted-attachments.js";
import { useWorldChatWait } from "./world-opening.js";
import { useLineInFlight } from "./line-in-flight.js";

/**
 * One conversation, drawn once (design turn 86).
 *
 * World Chat has a screen built around a conversation — a history rail, a points panel, wrap-up.
 * Production Chat has a *view* built around one, where the same turns sit beside what they are
 * shaping. Both need the transcript itself to look and behave identically, and two renderings of
 * one conversation drift the moment either is touched: a receipt style fixed here, a failure
 * that offers a retry there.
 *
 * So the transcript is this component and nothing else. What surrounds it — what is loaded, what
 * is staged, where the composer sits — belongs to the screen, because that is exactly what
 * differs between them.
 */
export function ConversationTranscript({
  workspace,
  running,
  progress,
  failure,
  canRetry,
  onStop,
  onRetry,
  onUndoBible,
  frameRuns = [],
  onSelectShot,
  shotLabel,
  empty,
  autoRead = null,
  about,
}: {
  workspace: WorldChatWorkspace | null;
  running: boolean;
  progress: string | null;
  failure: { turnId: string; status: string; detail?: string } | null;
  /** Retrying is saying something again, so it is held back while a wrap-up runs. */
  canRetry: boolean;
  onStop?: () => void;
  onRetry?: (turnId: string) => void;
  onUndoBible?: (fromVersion: number) => void;
  frameRuns?: readonly FrameRunState[];
  onSelectShot?: (shotId: string) => void;
  /** Names a shot for the report card; the run state carries ids, and only the screen has numbers. */
  shotLabel?: (shotId: string) => string;
  /** What stands in for the transcript before anything has been said. */
  empty?: React.ReactNode;
  /** The reply that has just finished and reads itself — Read replies (design turn 183). */
  autoRead?: string | null;
  /** What a docked thread is about (`chapter 02`): the author's lines about it lose their prefix. */
  about?: string;
}) {
  const navigate = useNavigate();
  const world = useStore().state?.world;
  const worldId = world?.meta.worldId;
  const messages = workspace?.messages ?? [];
  const visibleTurns = new Set(messages.filter((message) => message.role === "studio").map((message) => message.turnId));
  const humanDecisions = workspace?.humanDecisions ?? [];
  const transcriptActions = (workspace?.actions ?? []).filter(action => !effectCompositeReplacesAction(action, humanDecisions));
  const olderHumanDecisions = humanDecisions.filter(card => !card.turnId || !visibleTurns.has(card.turnId));
  // The message window is bounded; outstanding decisions and running work must stay reachable.
  const olderActions = transcriptActions.filter((action) =>
    !visibleTurns.has(action.turnId) &&
    ["pending", "approved", "awaiting-host", "queued", "running", "stale"].includes(action.status),
  );
  if (messages.length === 0 && olderActions.length === 0 && humanDecisions.length === 0 && !workspace?.humanDecisionProblems?.length && !running && !failure && empty) {
    return (
      <div className="fy-chat__transcript" aria-live="polite">
        {empty}
      </div>
    );
  }
  return (
    <div className="fy-chat__transcript" aria-live="polite">
      {workspace?.humanDecisionProblems?.map(problem => <p key={problem} className="fy-chat__notice" role="status">{problem}</p>)}
      {olderHumanDecisions.map(card => <HumanDecisionCardView key={card.id} card={card} />)}
      {workspace?.imageDisclosures?.map(disclosure => <div key={disclosure.provider} className="fy-chat__notice" role="note">
        Images may be shared with {disclosure.provider}: {disclosure.images.map(image => `${image.label}${image.posterOnly ? " (poster frame only)" : ""}`).join(", ")}.
      </div>)}
      {olderActions.length > 0 && (
        <div className="fy-chat__turn fy-chat__turn--studio fy-chat__turn--action" aria-label="Earlier actions">
          {[...new Set(olderActions.map(action => action.turnId))].map(turnId => <ConversationActionGroup key={turnId} actions={olderActions.filter(action => action.turnId === turnId)} known={transcriptActions} conversationSeq={workspace?.seq ?? 0} />)}
        </div>
      )}
      {messages.map((m) => {
        const review = m.role === "studio" && m.filmReview;
        const actions = m.role !== "studio" || m.turnId === undefined
          ? []
          : transcriptActions.filter((action) => action.turnId === m.turnId);
        return (
        <div
          key={m.id}
          className={cx(
            "fy-chat__turn",
            `fy-chat__turn--${m.role}`,
            actions.length > 0 && "fy-chat__turn--action",
          )}
        >
          <div className="fy-chat__bubble">
            {m.role === "studio" ? <ConversationReply key={m.id} text={m.text} /> : about === undefined ? m.text : withoutSubject(m.text, about)}
            {m.role === "user" && <ConversationAttachments ids={m.attachmentIds ?? []} attachments={workspace?.attachments ?? []} worldSlug={world?.meta.slug} />}
            {m.role === "studio" && m.receipts.length > 0 && (
              // One tick for the row, not one per receipt: the tick means "this is what was
              // read", and repeating it turned a footnote into a checklist.
              <div className="fy-chat__receipts">{`✓ ${m.receipts.join(" · ")}`}</div>
            )}
            {m.role === "studio" && m.refusals.length > 0 && (
              // Inside the bubble, under the reply it contradicts. A turn that says it ran a
              // command it was refused reads as wrong only if the refusal is right there
              // (issue 506); the same line a scroll away would never be joined up.
              <div className="fy-chat__refusals">{`✕ Refused: ${m.refusals.join(" · ")}`}</div>
            )}
          </div>
          {/*
            Arke's replies are long, and are prose somebody may want read back rather than read
            (issue 857) — in every chat that draws this transcript, on every width (design turn
            183). Only Arke's replies: nobody needs their own sentence spoken back to them, and a
            filed-take or frame-run report is a card about work done, not something said.
          */}
          {m.role === "studio" && workspace !== null && m.benchOutcome === undefined && m.frameRunOutcome === undefined && (
            <ReplyRead conversationId={workspace.conversationId} messageId={m.id} text={m.text} auto={autoRead === m.id} />
          )}
          {/*
            Outside the bubble, because it is not something the Studio said — it is something it
            did, to a file, already. The rail beside this transcript holds what is waiting for a
            yes; this is the opposite kind of thing, and it needs to look like it (master §4.5).
          */}
          {review && worldId && !isRemoteSession() && <Button size="sm" variant="outline" onClick={() => {
            const base = `/w/${worldId}/p/${review.productionId}`;
            if (review.kind === "return") {
              const query = new URLSearchParams({ scene: review.sceneId, shot: review.shotId, take: review.takeId });
              void navigate(`${base}/generate?${query}`);
            } else {
              void navigate(`${base}/scenes/${review.sceneId}?film=${review.kind === "animatic" ? "Animatic" : "Takes"}`,
                { state: review.kind === "score" ? { worldId, chatScore: review } : null });
            }
          }}>{review.kind === "return" ? "Review returned take" : review.kind === "score" ? `Review Take Score · ${review.resolution}p` : review.kind === "takes" ? "Open Takes" : "Review animatic"}</Button>}
          {m.productionPlan && <ProductionPlanCardView card={m.productionPlan} />}
          {m.bibleEdit && (
            <div className="fy-biblecard">
              <p className="fy-biblecard__text">
                <span className="fy-biblecard__what">Edited your bible · {m.bibleEdit.headings.join(", ")}</span>{" "}
                <span className="fy-mono">
                  v{m.bibleEdit.fromVersion} → v{m.bibleEdit.toVersion}
                </span>
              </p>
              <Button variant="ghost" onClick={() => onUndoBible?.(m.bibleEdit!.fromVersion)}>
                Undo
              </Button>
            </div>
          )}
          {m.benchOutcome && (
            /*
             * The same card as a frame run's report: a filed take is one more thing that came
             * back, and the shot is the whole of what a person needs to find it — the id under
             * the number only ever said which record, which nobody reads a transcript for.
             */
            <div className="fy-chat__runreport" aria-label="Filed production takes">
              {m.benchOutcome.rows.map((row) => (
                <div key={row.shotId} className="fy-chat__runreport-row" data-kind="filed" data-state="complete">
                  <button
                    type="button"
                    onClick={() => {
                      if (worldId === undefined) return;
                      void navigate(
                        `/w/${worldId}/p/${m.benchOutcome!.productionId}/scenes/${m.benchOutcome!.sceneId}?shot=${row.shotId}`,
                      );
                    }}
                  >
                    <span className="fy-chat__runreport-dot" aria-hidden="true" />
                    <span className="fy-chat__runreport-key">shot {row.shotNumber}</span>
                    {/* A filed still carries its artifact; a clip has only the take behind it. */}
                    <span>{row.artifactId === undefined ? "clip filed" : "frame filed"}</span>
                  </button>
                </div>
              ))}
            </div>
          )}
          {m.frameRunOutcome && (
            <FrameRunReport
              run={frameRuns.find((candidate) =>
                candidate.run.id === m.frameRunOutcome!.runId &&
                candidate.productionId === m.frameRunOutcome!.productionId &&
                candidate.run.sceneId === m.frameRunOutcome!.sceneId,
              ) ?? null}
              worldId={worldId}
              productionId={m.frameRunOutcome.productionId}
              sceneId={m.frameRunOutcome.sceneId}
              navigate={navigate}
              onSelectShot={onSelectShot}
              {...(shotLabel === undefined ? {} : { shotLabel })}
            />
          )}
          {actions.length > 0 && <ConversationActionGroup actions={actions} known={transcriptActions} conversationSeq={workspace?.seq ?? 0} />}
          {m.role === "studio" && m.preparingActions?.map(action => <section key={action.actionId} className="fy-actioncard" aria-label={`${action.title}, Preparing`}>
            <div className="fy-actioncard__head"><strong>{action.title}</strong><span className="fy-actioncard__status">Preparing</span></div>
            <p className="fy-actioncard__notice">The proposed change will appear here when it is ready to review.</p>
            <Button disabled>Preparing…</Button>
          </section>)}
          {m.role === "studio" && humanDecisions.filter(card => card.turnId === m.turnId).map(card => <HumanDecisionCardView key={card.id} card={card} />)}
        </div>
        );
      })}
      {/*
        The turn in flight, where its reply will be. In the transcript rather than on the composer
        because that is where the answer is going to appear, and it is where the eye already is
        after sending.
      */}
      {running && <Working label={progress} startedAt={workspace?.runStartedAt ?? null} {...(onStop ? { onStop } : {})} />}
      {/*
        A turn that failed says so where the reply would have been. Silence here is
        indistinguishable from never having asked, which is how a two-minute timeout reads as
        "nothing happens".
      */}
      {failure && !running && (
        <div className="fy-chat__failed" role="status">
          <div className="fy-chat__failedtext">{failureLine(failure)}</div>
          {/* A refusal that names a setting takes you to it (issue 1403): on a phone or a Fold the
              words "Settings → Harness → Advanced" were a route to memorise, not a way there. */}
          {failure.detail?.includes("Settings → Harness") && (
            <a className="fy-chat__retry" href="#/settings/harness">Open Harness settings</a>
          )}
          {canRetry && onRetry && (
            <button type="button" className="fy-chat__retry" onClick={() => onRetry(failure.turnId)}>
              Try that again
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const ACTION_STATUS: Record<ConversationActionCard["status"], string> = {
  pending: "Needs your decision",
  approved: "Approved",
  "awaiting-host": "Waiting for you",
  queued: "Queued",
  running: "Running",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
  denied: "Denied",
  stale: "Needs a fresh review",
  superseded: "Replaced",
};

/** setTimeout's delay is a signed 32-bit count of milliseconds; a longer one fires at once. */
const LONGEST_TIMEOUT = 2_147_483_647;

/**
 * Whether a pending generation card's quote has passed its expiry, turning true at that moment
 * rather than on the next render (issue 3387). Fifteen cards whose quotes expired at 04:37 still
 * said "Needs your decision" at 15:01 and offered an Approve that could only fail.
 */
function useQuoteExpired(action: ConversationActionCard): boolean {
  const expiresAt = action.status === "pending" && action.shown.body.family === "generation" ? action.shown.body.quoteExpiresAt : undefined;
  const at = expiresAt ? Date.parse(expiresAt) : Number.NaN;
  const [expired, setExpired] = useState(() => Number.isFinite(at) && at <= Date.now());
  const [wake, setWake] = useState(0);
  useEffect(() => {
    if (!Number.isFinite(at)) { setExpired(false); return; }
    const left = at - Date.now();
    setExpired(left <= 0);
    if (left <= 0) return;
    const timer = setTimeout(() => { if (Date.now() >= at) setExpired(true); else setWake((n) => n + 1); }, Math.min(left, LONGEST_TIMEOUT));
    return () => clearTimeout(timer);
  }, [at, wake]);
  return expired;
}

const DECIDABLE_CARD_FAMILIES = new Set([
  "authored-diff",
  "command",
  "destructive",
  "take-review",
  "generation",
  "host-action",
  "setting",
  "setup",
]);

const RefreshSceneCard = createContext<((title: string) => void) | null>(null);

export function ConversationPermissionCard({
  action,
  conversationSeq,
  after,
}: {
  action: ConversationActionCard;
  conversationSeq: number;
  /** What the card waits for, in the words of the list it is in: `After 1 to 4`. */
  after?: string | undefined;
}) {
  const { state } = useStore();
  const review = takeReviewLabels(action, state?.world);
  const title = review?.title ?? action.shown.title;
  const navigate = useNavigate();
  const card = useRef<HTMLElement>(null);
  const request = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  // The card's own status follows a few seconds later, while the quote is rechecked and queued.
  // Which decision was recorded: a Deny that said "Starting…" until its status followed read as approved.
  const refresh = useContext(RefreshSceneCard);
  const [recorded, setRecorded] = useState<"approve" | "deny" | null>(null);
  const [proposalReviewOpen, setProposalReviewOpen] = useState(false);
  const [proposalReviewNeeded, setProposalReviewNeeded] = useState(false);
  const needsProductionPreview = ["world-chat-production-create", "world-chat-production-metadata", "world-chat-production-scene-command", "world-chat-production-scene"].includes(action.actionKind);
  const supported = DECIDABLE_CARD_FAMILIES.has(action.shown.body.family) && (!needsProductionPreview || !!action.shown.productionPreview);
  const onPC = isRemoteSession() && isRemoteHostConversationAction(action.actionKind);
  const terminal = ["completed", "failed", "cancelled", "denied", "stale", "superseded"].includes(action.status);
  const expired = useQuoteExpired(action);

  /*
   * A press made as Arke's turn ends is refused for the conversation's position alone: the turn's
   * completion and receipts land just after its card does, and on 0.5.134 the first Approve of a
   * look card said "The conversation changed" with nothing on the card changed. Such a refusal
   * waits for the newer conversation and sends the same decision once more, only while the card
   * is still the one pressed (same status, same shown content); otherwise it says so.
   */
  const pressed = useRef<{ decision: "approve" | "deny"; seq: number; status: string; shown: string; retried: boolean } | null>(null);
  const [retryAfter, setRetryAfter] = useState<number | null>(null);
  const shownKey = JSON.stringify(action.shown);
  useEffect(() => {
    if (retryAfter === null) return;
    const press = pressed.current;
    const changed = "The conversation changed. Review the latest card and try again.";
    if (!press || shownKey !== press.shown || action.status !== press.status) {
      setRetryAfter(null); setBusy(false); setAnnouncement(changed); return;
    }
    if (conversationSeq <= retryAfter) {
      // The newer conversation normally follows within a moment; past that, the person decides again.
      const timer = setTimeout(() => { setRetryAfter(null); setBusy(false); setAnnouncement(changed); }, 5000);
      return () => clearTimeout(timer);
    }
    setRetryAfter(null);
    send(press.decision, conversationSeq);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retryAfter, conversationSeq, shownKey, action.status]);

  useEffect(
    () => subscribeConversationActionDecision((answer) => {
      if (answer.requestId !== request.current || answer.actionId !== action.actionId) return;
      request.current = null;
      if (answer.disposition === "refused" && answer.reason === "sequence-mismatch" && pressed.current && !pressed.current.retried) {
        pressed.current.retried = true;
        setRetryAfter(pressed.current.seq);
        return;
      }
      setBusy(false);
      setRecorded(answer.disposition === "recorded" ? answer.decision ?? pressed.current?.decision ?? "approve" : null);
      setProposalReviewNeeded(answer.disposition === "refused" && answer.reason === "validation-refused");
      setAnnouncement(
        answer.disposition === "recorded"
          ? `${title}: ${answer.decision === "approve" ? "approved" : "denied"}.`
          : answer.detail ?? `${title} could not be decided.`,
      );
      requestAnimationFrame(() => card.current?.focus());
    }),
    [action.actionId, title],
  );

  function send(decision: "approve" | "deny", seq: number) {
    const expectedStatus = action.status === "stale" ? "stale" : "pending";
    const sent = decideConversationAction(
      action.worldId,
      action.conversationId,
      action.actionId,
      seq,
      expectedStatus,
      decision,
    );
    if (sent === null) {
      setBusy(false);
      setAnnouncement("The decision could not be sent.");
      return;
    }
    if (pressed.current) pressed.current.seq = seq;
    request.current = sent;
    setBusy(true);
    setAnnouncement("");
  }
  const decide = (decision: "approve" | "deny") => {
    pressed.current = { decision, seq: conversationSeq, status: action.status, shown: shownKey, retried: false };
    send(decision, conversationSeq);
  };

  const body = <ConversationActionBody action={action} review={review} supported={supported} terminal={terminal} />;
  const comicDraft = action.actionKind === "world-chat-production-comic-script";
  const comicMake = action.actionKind === "world-chat-production-comic-make";
  const comicCard = comicMake || action.actionKind === "world-chat-production-comic-mode" || action.actionKind === "world-chat-production-comic-export";
  const savedProposal = action.status === "pending" && action.authority.kind === "proposal-manager"
    && ["world-chat-production-overview", "world-chat-production-prose-style", "world-chat-production-chapter"].includes(action.actionKind)
    && state?.world?.meta.worldId === action.worldId
    ? state.world.proposals.find(staged => staged.proposal.id === action.authority.id) : undefined;
  const chapterProposal = action.actionKind === "world-chat-production-chapter";
  const proposalReviewTitle = chapterProposal ? "Review full proposal" : "Review saved proposal";
  // Derive display counts from the saved draft without changing old cards' frozen approval digests.
  const excerptNotes = chapterProposal && savedProposal?.proposal.draftRevision === action.authorityRevision
    ? savedProposal.review?.targets.flatMap(target => target.fields.flatMap(field =>
      ([["Before", field.before], ["After", field.proposed]] as const).flatMap(([side, text]) => text !== null && text.length > 20_000
        ? [`${target.label}: ${field.field} (${side}) — excerpt, first 19,999 of ${text.length.toLocaleString("en-GB")} characters. Review the full proposal for the complete text.`] : []))) ?? [] : [];
  const hasExcerpt = chapterProposal && action.shown.body.family === "authored-diff"
    && action.shown.body.fields.some(field => [field.before, field.after].some(text => text?.length === 20_000 && text.endsWith("…")));
  const comicChapter = comicDraft ? state?.world?.proposals.find(p => p.proposal.id === action.authority.id)?.proposal.targets
    .map(target => /^productions\/[^/]+\/comic\/([^/]+)\.json$/.exec(target.path)?.[1]).find(Boolean) : undefined;
  const generation = action.shown.body.family === "generation";
  // A setup card's rows are what it does (design turn 290, rules 8 and 9): no sentence over them, and
  // the fact that stops it is said on its row and as the title of the Approve it turns off.
  const setup = action.shown.body.family === "setup";
  const setupBlocked = action.shown.body.family === "setup" && action.status === "pending" ? action.shown.body.blocked?.reason : undefined;
  const consequences = !generation && action.shown.ripples.length > 0 ? (
    <div className="fy-actioncard__body">
      <strong>Consequences</strong>
      <ul>{action.shown.ripples.map((ripple) => <li key={ripple}>{ripple}</li>)}</ul>
    </div>
  ) : null;
  return (
    <StudioCard id={action.actionId}><article
      ref={card}
      tabIndex={-1}
      className="fy-actioncard"
      data-action-id={action.actionId}
      data-status={action.status}
      data-expired={expired || undefined}
      aria-label={`${title}, ${expired ? "Expired" : ACTION_STATUS[action.status]}`}
    >
      <div className="fy-actioncard__head">
        <div>
          <h3>{title}</h3>
        </div>
        <span className="fy-actioncard__status">{recorded && action.status === "pending" ? (recorded === "deny" ? ACTION_STATUS.denied : "Starting…") : comicDraft && action.status === "pending" ? "Waiting in Pages" : expired ? "Expired" : ACTION_STATUS[action.status]}</span>
      </div>
      {/* A comic draft is read in Pages: its card names it and goes there (issue 2459). A song card
          has no picture: Show opened the production overview beside it (issue 3092). */}
      {!comicDraft && !comicCard && action.actionKind !== "world-chat-audio-spine-command" && <StudioShow action={action} />}
      {/* A proposal's rows are what it does; "Writes one reviewed world record" added nothing. */}
      {!comicDraft && !comicMake && !generation && !(action.shown.body.family === "authored-diff" && action.authority.kind === "proposal-manager") && !setup && <p className="fy-actioncard__consequence">{action.shown.consequence}</p>}
      {comicMake ? <ComicMakeCardBody action={action} /> : terminal ? (
        <details className="fy-actioncard__details">
          <summary>Review details</summary>
          {body}
          {consequences}
        </details>
      ) : <>{body}{consequences}</>}
      {action.statusDetail && !(comicMake && action.status === "completed") && !(generation && action.receipt) && <p className="fy-actioncard__notice">{action.statusDetail}</p>}
      {expired && !(recorded && action.status === "pending") && <p className="fy-actioncard__notice">Ask Arke for a fresh card.</p>}
      {!comicMake && !action.receipt?.generation && ["approved", "queued", "running", "completed", "failed", "cancelled"].includes(action.status) && action.shown.body.family === "generation" && <GenerationResults action={action} />}
      {action.actionKind === "world-chat-production-cut-export" && <ProductionExportReceipt action={action} />}
      <StagePlayblastReceipt action={action} />
      <ConversationFrameRunCard action={action} />
      {/* Which cards come first is also why approval waits, so the list's line stands for the
          coordinator's "Waiting for the card before it.": both said one thing twice (issue 3143).
          Any other reason, a denied or outdated card among them, is still said under it. */}
      {after && <p className="fy-actioncard__notice">{after}</p>}
      {action.blockedReason && !(after && action.blockedReason === CARD_WAITS_ON_EARLIER_CARD) && !setupBlocked && <p className="fy-actioncard__notice">{action.blockedReason}</p>}
      {savedProposal && proposalReviewNeeded && <p className="fy-actioncard__notice">{announcement}</p>}
      {excerptNotes.map(note => <p key={note} className="fy-actioncard__notice">{note}</p>)}
      {hasExcerpt && excerptNotes.length === 0 && <p className="fy-actioncard__notice">Excerpt shown.{savedProposal ? " Review the full proposal for the complete text." : ""}</p>}
      {action.decision && (
        <div className="fy-actioncard__audit">
          {/* Nobody was asked for this one (SPEC-041 R-17a), so it never reads as something they approved. */}
          {appliedWithoutAsking(action) ? "Applied without asking" : <>{action.decision.actorId === "local-user" ? "You" : action.decision.actorId}
          {` · ${action.decision.decision === "approve" ? "approved" : "denied"}`}</>}
          {` · ${shortDateTime(action.decision.decidedAt)}`}
        </div>
      )}
      {action.receipt && (
        <div className="fy-actioncard__receipt">
          <strong>Result</strong>
          <span>{action.receipt.summary}</span>
          {action.receipt.generation && <GenerationResults action={action} />}
          {action.receipt.kind === "bench-session" && state?.world ? (
            <Button variant="ghost" onClick={() => void navigate(`/w/${state.world!.meta.worldId}/artifacts/bench/${action.receipt!.id}`)}>
              Open Bench
            </Button>
          ) : null}
        </div>
      )}
      {state?.world?.meta.worldId === action.worldId && state.world.productions.filter(p => p.meta.id === action.productionId).map(production => <TimelineCardHistory key={production.meta.id} action={action} production={production} />)}
      {action.undo && <div className="fy-actioncard__audit">Undo available · {action.undo.kind}</div>}
      {/* A comic draft is kept or discarded in Pages alone (turn 256): deciding it here as well asked
          the same question twice. */}
      {comicDraft && action.status === "pending" && state?.world ? (
        <div className="fy-actioncard__actions">
          <Button variant="primary" onClick={() => void navigate(`/w/${state.world!.meta.worldId}/p/${action.productionId}/story/pages${comicChapter ? `?chapter=${encodeURIComponent(comicChapter)}` : ""}`)}>Review in Pages</Button>
        </div>
      ) : null}
      {supported && !comicDraft && !(recorded && action.status === "pending") && (action.status === "pending" || action.availableDecisions.includes("deny")) && (
        <div className="fy-actioncard__actions">
          {savedProposal && <Button variant={proposalReviewNeeded ? "primary" : "outline"} onClick={() => setProposalReviewOpen(true)}>{proposalReviewTitle}</Button>}
          {!(savedProposal && proposalReviewNeeded) && action.status === "pending" && !expired && (!onPC || action.availableDecisions.includes("approve")) && (onPC ? <OnYourPC>choose files and approve</OnYourPC> : <Button
            variant="primary"
            disabled={busy || !action.availableDecisions.includes("approve")}
            // Above the press: hung below, the tip ran past the foot of the approval window and gave it a scrollbar.
            {...(setupBlocked ? { hint: setupBlocked, className: "fy-tip--up" } : {})}
            onClick={() => decide("approve")}
          >
            {busy ? "Deciding…" : "Approve"}
          </Button>)}
          {refresh && action.status === "stale" && needsProductionPreview && <Button
            disabled={busy} onClick={() => refresh(title)}>Draft a fresh request</Button>}
          {action.availableDecisions.includes("deny") && <Button
            variant="ghost"
            disabled={busy || !action.availableDecisions.includes("deny")}
            onClick={() => decide("deny")}
          >
            Deny
          </Button>}
        </div>
      )}
      {(action.status === "queued" || action.status === "running") && action.actionKind === "world-chat-bench-generation" && action.shown.body.family === "generation" && action.shown.body.cancellationSupported && state?.world ? (
        <div className="fy-actioncard__actions">
          <Button variant="ghost" onClick={() => void navigate(`/w/${state.world!.meta.worldId}/artifacts/bench/${action.authority.id}`)}>
            Manage or cancel in Bench
          </Button>
        </div>
      ) : null}
      {!supported && (
        <p className="fy-actioncard__unsupported">This card type is not available in this version. Nothing can be approved.</p>
      )}
      {/* Heard, not read: the status above already says so, and this line stayed under the finished card. */}
      <div className={recorded ? "fy-sr-only" : "fy-actioncard__live"} aria-live="assertive" role="status">{announcement}</div>
      {savedProposal && <PageSheet open={proposalReviewOpen} onClose={() => setProposalReviewOpen(false)} title={proposalReviewTitle}>
        <ConnectedProposalPanel staged={savedProposal} onAccepted={() => setProposalReviewOpen(false)} />
      </PageSheet>}
    </article></StudioCard>
  );
}

/** A page plan or script is read in Pages; on the card its full text was JSON in a narrow column (issue 2421). */
function comicDraftSummary(after: string | null | undefined): string {
  const text = after?.trim() ?? "";
  if (text.length <= 60) return text || "Removed";
  try {
    const plan = JSON.parse(text) as { pages?: unknown };
    if (Array.isArray(plan.pages)) return `Page plan · ${plan.pages.length} ${plan.pages.length === 1 ? "page" : "pages"}`;
  } catch { /* A drafted script is words, not JSON. */ }
  return "Drafted pages";
}

function withoutWordRows<T extends { label: string }>(action: ConversationActionCard, fields: readonly T[]): readonly T[] {
  // A chapter's words are read on its page or under Review full proposal: printed here too, one draft ran to 8,800px.
  return fields.filter(field => action.actionKind !== "world-chat-production-chapter" || !(field.label.startsWith(CHAPTER_WORD_COUNT_LABEL) || /: (Prose|Status|Drafted against)$/.test(field.label)));
}

/** A record that doesn't exist yet has nothing to compare: every row read "Not set → …" under its own name. */
function freshRecord(fields: readonly { label: string; before?: string | null | undefined }[]): boolean {
  return fields.length > 1 && fields.every((field) => field.before === null || field.before === undefined);
}

function FreshRecord({ fields }: { fields: readonly { label: string; after?: string | null | undefined }[] }) {
  const sheets = useStore().state?.world?.sheets ?? [];
  const records = new Map<string, { name: string; value: string }[]>();
  for (const { label, after } of fields) {
    const split = label.indexOf(": "), record = split < 0 ? "" : label.slice(0, split), name = split < 0 ? label : label.slice(split + 2);
    // Filing, not content: "Lost Property: Chapter ID → lost-property", forty rows for five chapters.
    if (!after || name === "Chapter ID" || name === "Order" || (name === "Retired" && after === "No") || (name === "Status" && after === "planned")) continue;
    // A character is named, not filed: "Point of view → wren-halloway".
    records.set(record, [...records.get(record) ?? [], { name, value: sheets.find((sheet) => sheet.id === after)?.name ?? after }]);
  }
  return <>{[...records].map(([record, rows]) => <div key={record} className="fy-actioncard__record">
    {records.size > 1 && <h4>{record}</h4>}
    {/* The heading says the title when there are several; alone, its row must. */}
    {rows.filter((row) => records.size === 1 || !(row.name === "Title" && row.value === record)).map((row) => <div key={row.name} className="fy-actioncard__change fy-actioncard__change--new"><strong>{row.name}</strong><span>{row.value}</span></div>)}
  </div>)}</>;
}

/** What will be made, on what and for how much. The rest of the sealed quote is one press away. */
function GenerationBody({ action, body, terminal }: { action: ConversationActionCard; body: Extract<ConversationActionCard["shown"]["body"], { family: "generation" }>; terminal: boolean }) {
  const row = useStore().state?.app.manifest?.models.find(entry => entry.id === body.model);
  const model = row?.displayName ?? body.model;
  const facts = [model, body.quantity > 1 ? `${body.quantity} results` : null, body.dimensions, body.durationSec ? `${body.durationSec}s` : null].filter(Boolean).join(" · ");
  // A Higgsfield balance is read in credits (issue 3348), so the price says them beside the dollars.
  const credits = row && body.estimatedMicroUsd !== undefined ? providerCreditsLabel(row.provider, body.estimatedMicroUsd) : null;
  const details = <>
    <p>{body.purpose} · {body.output}</p>
    {(body.exclusions ?? []).length > 0 && <p>Exclusions · {(body.exclusions ?? []).join(" · ")}</p>}
    {body.references.length > 0 && <p>References · {body.references.map((reference) => `${reference.id} · ${reference.role}`).join("; ")}</p>}
    {/* A frozen setting that only reads as JSON tells a person nothing; the quote still seals it. */}
    {(body.options ?? []).filter((option) => !/^[{[]/.test(option.value)).map((option) => <p key={option.label}>{option.label} · {option.value}</p>)}
    {body.audioPolicy && <p>Audio · {body.audioPolicy}</p>}
    {(body.deterministicInputs ?? []).length > 0 && <p>Frozen inputs · {(body.deterministicInputs ?? []).join(" · ")}</p>}
    {(body.privacy ?? []).map((line) => <p key={line}>{line}</p>)}
    {body.enforceableCapMicroUsd !== undefined && <p>Limit · {formatMicroUsd(body.enforceableCapMicroUsd)}</p>}
    {body.quoteDigest && <><p>Digest · {body.quoteDigest}</p><p>Expires · {body.quoteExpiresAt ? new Date(body.quoteExpiresAt).toLocaleString() : ""}</p></>}
  </>;
  // A scene's dub (design turn 294c): what goes, line by line, and what it costs, with the prompt one press away.
  if (/^Dub scene \d+$/.test(body.purpose) && (body.options ?? []).some((option) => option.label === "Picture")) {
    return <div className="fy-actioncard__body">
      {(body.options ?? []).filter((option) => option.label !== "Production").map((option) => <div key={option.label} className="fy-actioncard__line"><strong>{option.label}</strong><span>{option.value}</span></div>)}
      <div className="fy-actioncard__line"><strong>Cost</strong><span>{body.estimatedMicroUsd !== undefined ? `${formatMicroUsd(body.estimatedMicroUsd)}${credits ? ` · ${credits}` : ""}` : body.cost}</span></div>
      <details className="fy-actioncard__details"><summary>Prompt</summary><p className="fy-generation-card__prompt">{body.prompt}</p></details>
      {terminal ? details : <details className="fy-actioncard__details"><summary>Details</summary>{details}</details>}
    </div>;
  }
  return <div className="fy-actioncard__body">
    {/* A clip's shots first: the pictures and the lines are read before the words that ask for them. */}
    <GenerationStoryboard action={action} />
    {/* The words as they are sent, with their own lines: a clip's prompt is a beat a line, and run together it could not be read. */}
    <p className="fy-generation-card__prompt">{body.prompt}</p>
    <GenerationReferences action={action} />
    <div className="fy-actioncard__line"><strong>{facts}</strong><span>{usesCodexImagePlan(body) ? CODEX_IMAGE_PLAN_LABEL : body.estimatedMicroUsd !== undefined ? `${formatMicroUsd(body.estimatedMicroUsd)}${credits ? ` · ${credits}` : ""}` : body.cost}</span></div>
    {body.estimateMayVary && <p className="fy-actioncard__notice">Estimate only. Actual provider cost may differ.</p>}
    {/* A settled card already folds its whole body under Review details. */}
    {terminal ? details : <details className="fy-actioncard__details"><summary>Details</summary>{details}</details>}
  </div>;
}

function ConversationActionBody({ action, review, supported, terminal }: { action: ConversationActionCard; review: ReturnType<typeof takeReviewLabels>; supported: boolean; terminal: boolean }) {
  const body = action.shown.body;
  if (!supported) return null;
  if (action.shown.productionPreview) return <><ProductionCardBody preview={action.shown.productionPreview} action={action} />
    {action.shown.productionPreview.kind === "production" && body.family === "authored-diff" && <div className="fy-actioncard__body">{body.fields.map(field => <div key={field.label} className="fy-actioncard__change"><strong>{field.label}</strong><span className="fy-actioncard__before">{field.before ?? "Not set"}</span><span aria-hidden="true">→</span><span>{field.after ?? "Removed"}</span></div>)}</div>}
    {body.family === "authored-diff" && [...body.conflicts, ...body.openChoices].map(line => <p key={line} className="fy-actioncard__notice">{line}</p>)}</>;
  switch (body.family) {
    case "authored-diff":
      if (action.actionKind === "world-chat-production-comic-script") return <div className="fy-actioncard__body">
        {[...new Set(body.fields.filter(field => field.after && field.after !== "0 pages").map(field => comicDraftSummary(field.after)))].map(line => <p key={line} className="fy-actioncard__line">{line}</p>)}
        {[...body.conflicts, ...body.openChoices].map((line) => <p key={line} className="fy-actioncard__notice">{line}</p>)}
      </div>;
      return <div className="fy-actioncard__body">
        <ChapterWordCounts changes={measuredChapterWords(action)} />
        {action.sheetCreationProseFields ? <ProposalReviewFields target={{ action: "create", fields: body.fields.map((field, index) => ({
          field: field.label, before: field.before, proposed: field.after, metadata: !action.sheetCreationProseFields!.includes(index),
        })) }} /> : action.authority.kind === "proposal-manager" && freshRecord(withoutWordRows(action, body.fields)) ? <FreshRecord fields={withoutWordRows(action, body.fields)} /> : withoutWordRows(action, body.fields).map((field) => <div key={field.label} className="fy-actioncard__change">
          <strong>{field.label}</strong>
          <span className="fy-actioncard__before">{field.before ?? "Not set"}</span>
          <span aria-hidden="true">→</span>
          <span>{field.after ?? "Removed"}</span>
        </div>)}
        {[...body.conflicts, ...body.openChoices].map((line) => <p key={line} className="fy-actioncard__notice">{line}</p>)}
      </div>;
    case "command":
      return <div className="fy-actioncard__body">
        {body.commands.map((command) => <div key={`${command.label}:${command.detail ?? ""}`} className="fy-actioncard__line"><strong>{command.label}</strong>{command.detail && <span>{command.detail}</span>}</div>)}
        {body.pictureStrip && <ol aria-label="Resulting picture strip" className="fy-actioncard__strip">{body.pictureStrip.map(clip => <li key={clip.id}><strong>{clip.label}</strong><span> Frames {clip.startFrame}–{clip.startFrame + clip.durationFrames}</span></li>)}</ol>}
        <p>{body.expectedResult}</p>
      </div>;
    case "destructive":
      return <div className="fy-actioncard__body">
        <strong>Will remove</strong>
        <ul>{body.removed.map((item) => <li key={item}>{item}</li>)}</ul>
        {body.retained.length > 0 && <p>Retained: {body.retained.join(" · ")}</p>}
        {body.dependentChanges.length > 0 && <p>Dependent changes: {body.dependentChanges.join(" · ")}</p>}
        {body.blockers.map((line) => <p key={line} className="fy-actioncard__notice">{line}</p>)}
        <p>Undo {body.undoAvailable ? "available" : "not available"}</p>
      </div>;
    case "take-review": {
      const history = review?.history ?? body.reviewHistory ?? [];
      return <div className="fy-actioncard__body">
        <TakeComparisonCard action={action} />
        <p>{body.mediaKind} · {body.destination}</p>
        {body.scene && <p>Scene: {body.scene}</p>}
        {body.shot && <p>Shot: {body.shot}</p>}
        {body.currentSelection && <p>Current selection: {review?.currentSelection ?? body.currentSelection}</p>}
        {body.reason && <p>{body.reason}</p>}
        {body.rejectionCitation && (
          <p>Cites {body.rejectionCitation.sheet} · {body.rejectionCitation.field}{body.rejectionCitation.note ? ` · ${body.rejectionCitation.note}` : ""}</p>
        )}
        {history.length > 0 && <><strong>Review history</strong><ul>{history.map((line) => <li key={line}>{line}</li>)}</ul></>}
      </div>;
    }
    case "host-action":
      return <div className="fy-actioncard__body"><strong>{body.action}</strong><p>{body.effect}</p></div>;
    case "setting":
      return <div className="fy-actioncard__body"><div className="fy-actioncard__change"><strong>{body.setting}</strong><span className="fy-actioncard__before">{body.current ?? "Not set"}</span><span aria-hidden="true">→</span><span>{body.proposed ?? "Not set"}</span></div>{body.consequences.map((line) => <p key={line}>{line}</p>)}</div>;
    case "generation":
      return <GenerationBody action={action} body={body} terminal={terminal} />;
    case "setup":
      return <SetupBody body={body} />;
  }
}

/**
 * A setup card's rows (SPEC-067 R-30; design turn 290, rules 8 and 9): a fresh record's, a label
 * and a value, in one order. What it adds with the dependencies first, the download, the peak on
 * disk, the free space on each volume, what it needs and what this PC has, then a licence line
 * for each thing added. The fact that stops the install takes the warning colour on its own row;
 * no line is added under the rows.
 */
function SetupBody({ body }: { body: Extract<ConversationActionCard["shown"]["body"], { family: "setup" }> }) {
  const row = (label: string, value: string, key: string, blocked = false) =>
    <div key={key} className={cx("fy-actioncard__change", "fy-actioncard__change--new", blocked && "fy-actioncard__change--blocked")}><strong>{label}</strong><span>{value}</span></div>;
  return <div className="fy-actioncard__body"><div className="fy-actioncard__record">
    {body.adds.map((part, index) => row(index === 0 ? "Adds" : "", [part.name, part.version, sizeMb(part.downloadMb)].filter(Boolean).join(" · "), `adds:${index}`))}
    {row("Download", sizeMb(body.downloadMb), "download")}
    {row("On disk", sizeMb(body.diskMb), "disk")}
    {body.free.map((volume, index) => row(index === 0 ? "Free" : "", `${sizeMb(volume.freeMb)} on ${volume.volume}${volume.shortMb > 0 ? ` · ${sizeMb(volume.shortMb)} short` : ""}`, `free:${index}`, volume.shortMb > 0))}
    {body.needs && row("Needs", body.needs, "needs")}
    {body.machine && row("This PC", body.machine, "machine", body.blocked?.fact === "hardware")}
    {body.adds.map((part, index) => row(index === 0 ? "Licence" : "", `${part.licence} · ${part.source}`, `licence:${index}`))}
  </div></div>;
}

/**
 * An author's line as they said it, without the subject prefix the dock put before it for the
 * thread — when that prefix names `about`, what the dock is about. The master draws the line bare
 * (126b `Draft the rest.`, 128b `Tighten this.`); shown whole, four presses of one prompt read
 * `About chapter 02: Draft the rest` four times in the bubbles (installed app, 2026-10-05). A
 * passage's prefix goes with its quote, which is on the page. The thread is the production's own,
 * so a line about another chapter, said from that chapter's dock, keeps its words whole here.
 */
export function withoutSubject(text: string, about: string): string {
  const name = about.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const prefix = new RegExp(`^About (?:${name}:|this passage in ${name}(?:, paragraph \\d+)?: «[\\s\\S]*?») ([\\s\\S]+)$`);
  return prefix.exec(text)?.[1] ?? text;
}

/**
 * Why a turn ended without a reply, in the words the screen can say out loud.
 *
 * A rejected answer is not a failed request, and telling somebody "that did not go through" when
 * the studio answered and the gate refused the answer sends them to press retry against a
 * refusal that will repeat. Found by driving (2026-08-21): two season turns died on an
 * unverifiable quotation and the screen offered nothing but "try again".
 */
export function failureLine(failure: { status: string; detail?: string }): string {
  // Refused before anything was asked: the reason is the whole of it, in its own words.
  if (failure.detail?.startsWith("unavailable: ")) {
    const reason = failure.detail.slice("unavailable: ".length).trim();
    return `${reason}${/[.!?]$/.test(reason) ? "" : "."} Your message is still here.`;
  }
  const rejected = failure.detail?.startsWith("rejected: ") === true;
  if (rejected) {
    // The detail may end on its own full stop (issue 1403 found "fences.." on screen).
    const why = failure.detail!.slice("rejected: ".length).trim().replace(/[.!?]+$/, "");
    // Said as Arke's answer, not the studio's refusal (issue 3112): the person asked Arke, and
    // "the studio answered and the answer was refused" named machinery they never see.
    return `Arke's answer couldn't be used: ${why}. Your message is still here; try again, or ask a different way.`;
  }
  const opening =
    failure.status === "timeout"
      ? "That took too long and stopped."
      : failure.status === "interrupted"
        ? "That turn was interrupted. You can retry it."
        : failure.status === "budget-exceeded"
          // The detail says which budget and what to do about it (issue 1265): a turn too big for
          // a local model's window is not fixed by pressing retry.
          ? failure.detail ? `${failure.detail[0]!.toUpperCase()}${failure.detail.slice(1)}.` : "That turn ran past its budget and stopped."
          : "That did not go through.";
  return `${opening} Nothing was lost — your message is still here.`;
}

/**
 * What a chip says about a file, beyond its name.
 *
 * Three states and two of them are marked. A file the chat cannot open says so, because a chip
 * that looks attached while the reply cannot see it is the worst of the three. A PDF or a Word
 * file says "text only": the words came through and the pictures, tables and layout did not,
 * which somebody who attached a deck for its images needs to know before they ask about one.
 */
export function attachmentChipLabel(attachment: { fileName: string; readability: string; promoted?: boolean; imageInspection?: "prepared" }): string {
  const state = [
    ...(attachment.imageInspection === "prepared" ? ["image prepared for inspection"] : attachment.readability === "not-readable" ? ["not readable in chat"] : []),
    ...(attachment.readability === "extracted-text-available" ? ["text only"] : []),
    ...(attachment.promoted === true ? ["filed in world"] : []),
  ];
  return state.length > 0 ? `${attachment.fileName} · ${state.join(" · ")}` : attachment.fileName;
}

/**
 * A conversation's title, from the first thing said in it (design turn 95).
 *
 * The wire caps a title at 200 characters, and a frame that breaks its schema is dropped without
 * a word — so an opening message longer than that vanished: composer cleared, no conversation, no
 * error, nothing on disk. Anything a person types is a plausible opening, and 200 characters is
 * about two sentences, so this was reachable by saying one ordinary paragraph.
 */
export function conversationTitle(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  // The wire refuses an empty title and drops the frame without a word, so this function is
  // total (review 2026-08-22): whitespace in, a real name out.
  if (flat === "") return "New conversation";
  if (flat.length <= 200) return flat;
  // Break at a word so the label reads as a clipped sentence rather than a severed one.
  const cut = flat.slice(0, 199);
  const space = cut.lastIndexOf(" ");
  return (space > 120 ? cut.slice(0, space) : cut) + "…";
}

/**
 * The production's own thread — Production Chat, and its episode and scene kin (turns 86, 89).
 *
 * One continuous conversation per production (SPEC-023 R-20), so every view here enters the same
 * thread with its own subject in focus. The first message creates it — a person should not have
 * to make a conversation before they can say anything — and it is opened on arrival and released
 * on the way out, so a session that visits every view still holds one workspace.
 */
/**
 * An ask a page hands the dock (the chapter's selection menu), with its words and subject fixed
 * at the press. `draft` only starts a line in the composer. `sent` is set by the dock once it has
 * gone, with the request id the coordinator answers for.
 */
export type DockAsk = {
  line: string;
  text: string;
  /** A rewrite whose answer lands on the page (SPEC-056 R-24): sent without opening the app's Chat. */
  quiet?: boolean;
  subject?: WorldChatSubject;
  replyOnly?: boolean;
  draft?: boolean;
  /**
   * `rejoins` is the store's count when it went, or when it was last asked after: a larger one
   * means its answer may have been lost, and the coordinator is asked where it stands.
   */
  sent?: { requestId: string; at: string; rejoins: number; conversationId: string };
  /** A line lost on the way, tried again under the request it first went as. */
  again?: string;
  /**
   * Said first into a thread it opened, which has not arrived yet: `was` is the thread before,
   * `rejoins` the store's count when the create went, `request` the create's own id.
   */
  opening?: { was: string | null; rejoins: number; request: string };
  /**
   * The coordinator's answer for `sent`, kept with the ask by whoever holds it (codex on PR 1232):
   * the store's own record of answers is bounded, and an ask can wait a long while for its dock.
   */
  answered?: boolean;
  /** Which press made it: the same words pressed twice are two presses. */
  press?: string;
  /** Sent and not taken: shown to be tried again or dismissed. */
  declined?: boolean;
  /** What refused it, when the coordinator said (issue 3442): shown after "Not sent". */
  why?: string;
  /** What the author has typed to finish a `draft` line, kept by the page with the ask. */
  typed?: string;
};

export type ProductionConversationProps = {
  worldId: string | undefined;
  productionId: string | undefined;
  placeholder: string;
  eyebrow?: string;
  heading?: string;
  /** What stands where the transcript will be, before anything has been said. */
  emptyLine: string;
  footer?: React.ReactNode;
  /** What the understanding rail says before there is any. */
  pointsEmpty?: string;
  /** Turn 171's full-page Develop layout; episodic docks keep their own layout. */
  contextSummary?: string;
  stagedTitle?: string;
  /**
   * Which thread this view enters. The production's own by default; an episode or a scene names
   * itself, because the coordinator gives each context its own briefing (R-20) and a message about
   * episode 3 sent into the season's thread arrives with the wrong thing in focus.
   */
  entry?: WorldChatContext;
  /** What the placeholder bubble calls this thread while its workspace loads. */
  openingNote?: string;
  /**
   * What sits beside the transcript instead of the points. The rail has two states and never both
   * at once (turn 91): while talking it is what the conversation understood; once a proposal is
   * staged it is that proposal, under one Accept. A screen showing both would be claiming a point
   * is a proposal, which is the promise the gate exists to keep.
   */
  side?: React.ReactNode;
  /**
   * An opening line typed somewhere else — day one's box — handed over to be said here. It is
   * said rather than merely titled: creating a conversation does not take a turn, so a screen
   * that only creates leaves the first thing a person said unanswered (turn 95).
   */
  openWith?: string;
  /**
   * Docked beside the thing it is about, rather than filling a screen of its own (turns 99, 100).
   * The subject goes in the panel's head, the transcript takes the height, and what would be the
   * side rail — a staged proposal, or the understanding and its wrap-up — sits in a strip above
   * the composer. There is no room for a rail beside a 360px column, and no need for one: the
   * change a proposal makes is drawn on the page beside it.
   */
  dock?: {
    title: string;
    subject: string;
    thumbnail?: { src: string; alt: string };
    conversationFirst?: boolean;
    /** Puts the assistant away. The head draws its pin only when there is somewhere to go. */
    onPutAway?: () => void;
    /** Flips the subject between the shot and the whole scene; the title is a button when set. */
    onToggleSubject?: () => void;
    /** Quick asks above the composer, each said as it stands. */
    /**
     * Quick asks. A prompt that promises a reply and nothing else (turn 128: `Hold this against
     * the style`) says so, and the send carries it, so the coordinator refuses any action the
     * turn comes back with.
     */
    prompts?: readonly (string | { label: string; replyOnly?: boolean; press?: () => void })[];
    /**
     * An ask handed in from outside the dock, said once as a quick ask is. `draft` only puts the
     * line in the composer for the author to finish. The page clears it in `onAskTaken`.
     */
    ask?: DockAsk;
    /** The dock's word on the ask: sent (the ask back, marked), or done with (null). */
    onAsk?: (next: DockAsk | null) => void;
    /**
     * Said before whatever is typed while a shot is the subject. The thread enters at the scene,
     * so the shot the dock names has to be in the words themselves or the studio never hears it.
     */
    subjectPrefix?: string;
    /**
     * What the prefix names while this dock says it — `chapter 02`, `shot 12`. A line said about
     * it is drawn without the prefix (`withoutSubject`); the head already names the subject.
     */
    about?: string;
    /**
     * A line over the prompts that says what the subject is right now — `about this passage ·
     * 42 words` (turn 128). The prefix is what the thread hears; this is what the author sees.
     */
    subjectLine?: string;
    /** Names a shot for the report card; the run state carries ids, and only the screen has numbers. */
    shotLabel?: (shotId: string) => string;
    /**
     * The line under the composer, drawn only when there is one.
     *
     * There used to be a default here promising that talking changes nothing, under every dock
     * in the app. That is the rule the docks are built to and it belongs in the rule, not on
     * nine screens (design turn 69). What is left is the exception: a dock that offers a direct
     * write — the scene's name (SPEC-036 R-38) — has to say so, because there the promise would
     * be false the moment the offer was taken.
     */
    note?: string;
  };
  onSelectShot?: (shotId: string) => void;
  /** What is selected on the timeline while they talk (SPEC-039 R-26), sent with each turn. */
  subject?: WorldChatSubject;
};

export function ProductionConversation(props: ProductionConversationProps) {
  const global = useGlobalChat(), client = useClientRender(), world = useStore().state?.world;
  if (global && client && world && props.worldId === world.meta.worldId) return <GlobalConversationEntry props={props} world={{ worldId: world.meta.worldId, name: world.meta.name }} />;
  return <ProductionConversationBody {...props} />;
}

export function ProductionConversationBody({
  worldId,
  productionId,
  placeholder,
  eyebrow,
  heading,
  emptyLine,
  footer,
  pointsEmpty,
  entry,
  openingNote,
  side,
  openWith,
  dock,
  onSelectShot,
  subject,
  contextSummary,
  stagedTitle,
}: ProductionConversationProps) {
  const { state, connection, rejoins, worldChatHolds } = useStore();
  /**
   * The world is still opening, so no line can be taken yet (issue 3386): every way this thread
   * is said into waits for it — Send, a quick ask, a page's ask, a handover, a retry — and the
   * composer says what for. The words stay where the author or the page put them.
   */
  const wait = useWorldChatWait(worldId);
  const navigate = useNavigate();
  useEffectReviewNavigation(worldId, productionId);
  const presentation = useConversationPresentation();
  const historyPage = presentation?.historyPage;
  const mediaNavigation = useConversationNavigationGuard();
  const [message, setMessage] = useConversationState("draft", "");
  /** A line said here stays in the box until it is taken, and comes back if it is not (issue 3442). */
  const line = useLineInFlight({ worldId, draft: message, setDraft: setMessage, connection, rejoins });
  const [turnModelId, setTurnModelId] = useConversationState<string | undefined>("languageModel", undefined);
  const [replacement, setReplacement] = useConversationState<{ missing: string; id: string } | undefined>("modelReplacement", undefined);
  /** This chat's own effort per model, by the model's reference (design turn 195): chosen with the model, spent with it. */
  const [chatVariants, setChatVariants] = useConversationState<Readonly<Record<string, string>>>("variants", {});
  const [pendingRemember, setPendingRemember] = useConversationState<string | undefined>("pendingRemember", undefined);
  /*
   * Wrap-up state lives here rather than inside WrapUp (review 2026-08-22): retry is a way of
   * saying something again, so it is held back while a wrap-up commits — a condition the
   * transcript needs and a child's local state could not express.
   */
  /*
   * Which subject is waiting, not whether something is (codex, 2026-08-23).
   *
   * A boolean here belonged to the dock, and the dock outlives the subject under it: one thread
   * serves the production, its episodes and its scenes. Wrapping episode A and walking to B
   * carried A's wait onto B's button; resetting on arrival then lost it when you walked back to A
   * while it was still committing. A single key fixed both and still lost A's wait the moment B
   * was wrapped too, because wrap-ups on different subjects genuinely do run at once — the
   * coordinator has no idea these are the same dock. A set says what is true: each wait shows on
   * the subject it was started from, survives leaving and returning, and outlives the next one.
   */
  const [wrappingKeys, setWrappingKeys] = useState<ReadonlySet<string>>(() => new Set());
  /** An opening message waiting for the conversation it opened to arrive. */
  const [opening, setOpening] = useConversationState<{
    text: string;
    attach?: boolean;
    files?: readonly File[];
    onAttached?: (refusals: readonly {name:string;reason:string}[]) => void;
    was: string | null;
    subject?: WorldChatSubject;
    modelId?: string;
    /** This turn's effort for the model that answers (design turn 195). */
    variant?: string;
    replyOnly?: boolean;
    /** Told the request id, and the thread, once the line is sent into the thread this opened. */
    onSent?: (requestId: string, conversationId: string) => void;
  } | null>("opening", null);
  useLayoutEffect(() => { presentation?.owner.holdOpening(presentation.key, opening !== null); }, [presentation?.owner, presentation?.key, opening]);
  const [busyMedia, setBusyMedia] = useState<string | null>(null);
  const [mediaRefusal, setMediaRefusal] = useState<string | null>(null);
  /** The dock's points: put away by default (turn 92), opened by a refusal that points at them (issue 909). */
  const [pointsOpen, setPointsOpen] = useState(false);
  const phone = useMediaQuery("(max-width: 899px)");
  const phoneHeader = usePhone();
  const half = useMediaQuery(ARKE_HALF_QUERY);
  const compact = useCompact();
  const [modelsOpen, setModelsOpen] = useState(false);
  const [sideOpen, setSideOpen] = useState(false);
  const [notesCollapsed, setNotesCollapsed] = useState<boolean | undefined>(undefined);
  const [attachmentTrouble, setAttachmentTrouble] = useConversationState<readonly { name: string; reason: string }[]>("attachmentTrouble", []);
  const checkText = (text: string) => {
    const reason = worldChatTextRefusal(text);
    setAttachmentTrouble(previous => {
      const rest = previous.filter(item => item.name !== "Message");
      return reason ? [...rest, { name: "Message", reason }] : rest.length === previous.length ? previous : rest;
    });
    return reason === null;
  };
  const mediaRequest = useRef<{ requestId: string; candidateId: string; conversationId: string; path: string } | null>(null);
  const context: WorldChatContext = entry ?? { kind: "production", productionId: productionId ?? "" };
  const hasContext = entry !== undefined || !!productionId;
  const contextKey = JSON.stringify(context);
  const wrapping = wrappingKeys.has(contextKey);
  const setWrapping = (next: boolean) =>
    setWrappingKeys((keys) => {
      if (keys.has(contextKey) === next) return keys;
      const out = new Set(keys);
      if (next) out.add(contextKey);
      else out.delete(contextKey);
      return out;
    });
  /*
   * Navigating between subjects reuses this mounted component (episode 3 → episode 4), and an
   * unsent draft typed against one subject must not be sent into the other's thread
   * (review 2026-08-22). The handover latch resets with it, for the same reason.
   */
  useEffect(() => {
    if (presentation) return;
    setMessage("");
    setTurnModelId(undefined);
    setReplacement(undefined);
    setChatVariants({});
    setPendingRemember(undefined);
    setOpening(previous => { previous?.onAttached?.([]); return null; });
    setBusyMedia(null);
    setMediaRefusal(null);
    mediaRequest.current = null;
  }, [contextKey]);
  useEffect(() => {
    if (state?.app.health.harness.status === "healthy") {
      listHarnessModels();
    }
  }, [state?.app.health.harness.status, state?.app.harnessInfo?.generation]);
  const rememberedLanguageModel = productionModel(state, productionId, "llm");
  const inheritedModel = writingAgentModel(state, "world-builder") ?? rememberedLanguageModel;
  // Only a populated catalogue can confirm a missing default. Keep its replacement local to
  // this conversation and stop using it if the saved model changes or returns (issue 3868).
  const missing = inheritedModel && state?.app.harnessModelStatus?.status === "ready" && state.app.harnessModels?.length
    && !findHarnessModel(inheritedModel, state.app.harnessModels, state.app.manifest?.models) ? inheritedModel : undefined;
  const languageModelId = turnModelId ?? (replacement && replacement.missing === missing ? replacement.id : undefined);
  // Keep the chosen model visible until the authoritative save arrives, including legacy ids.
  useEffect(() => {
    if (pendingRemember !== undefined && pendingRemember === rememberedLanguageModel) {
      if (languageModelId === pendingRemember) setTurnModelId(undefined);
      setPendingRemember(undefined);
    }
  }, [languageModelId, rememberedLanguageModel, pendingRemember]);
  const effectiveLanguageModelId = languageModelId ?? inheritedModel;
  const model = effectiveLanguageModelId ? findHarnessModel(effectiveLanguageModelId, state?.app.harnessModels ?? [], state?.app.manifest?.models) : undefined;
  const modelEntry = model ? harnessModelManifestEntry(model, state?.app.manifest?.models) : undefined;
  const authorLocation = modelEntry ? (modelProviderInfo(modelEntry).local ? "local" : "cloud")
      : ["claude", "codex"].includes(state?.app.harnessInfo?.generation ?? "") ? "cloud" : "model";
  const languageUnavailableReason = missing && !languageModelId && productionId
    ? "Your saved model is no longer available. Choose another model for this chat."
    : languageChoiceReason(state, effectiveLanguageModelId);
  // The effort belongs to a model, so it is kept by the model's reference: this chat's own choice,
  // else what the production kept for that model. Nothing is sent for a model nobody named: the
  // harness's default has no session pinned to it for an effort to apply to.
  const effortRef = model ? harnessModelReference(model) : effectiveLanguageModelId;
  const keptVariant = effortRef !== undefined ? productionVariants(state, productionId)?.[effortRef] : undefined;
  const chatVariant = effortRef !== undefined ? chatVariants[effortRef] : undefined;
  const effectiveVariant = chatVariant ?? keptVariant;
  const variantSet = chatVariant !== undefined && chatVariant !== keptVariant;
  const modelSet = languageModelId !== undefined && (missing !== undefined || languageModelId !== rememberedLanguageModel);
  const thread = useMemo(() => {
    const wanted = JSON.parse(contextKey) as WorldChatContext;
    const rows = (state?.world?.conversations ?? []).filter((c) => sameContext(c.entryContext, wanted));
    if (presentation?.newThread && !presentation.conversationId) {
      // The global owner's create-result binds the exact request, including while another
      // world is open. An unrelated workspace arrival cannot identify this new thread.
      return null;
    }
    return presentation?.conversationId ? rows.find(row => row.id === presentation.conversationId) ?? null : [...rows].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
  }, [state?.world?.conversations, state?.worldChat?.conversationId, contextKey, presentation?.conversationId, presentation?.newThread, opening?.was]);
  const conversationId = presentation?.conversationId ?? thread?.id ?? null;
  /** Chips taken off, kept with the conversation on this device rather than for a session (issue 3419). */
  const omittedAttachments = useOmittedAttachments(worldId, conversationId);
  useEffect(() => { presentation?.owner.reportConversation(presentation.key, conversationId); }, [presentation?.owner, presentation?.key, conversationId]);

  useEffect(
    () =>
      subscribeWorldChatMediaOpened((answer) => {
        if (
          answer.requestId !== mediaRequest.current?.requestId ||
          answer.conversationId !== mediaRequest.current.conversationId ||
          answer.worldId !== worldId
        ) return;
        const requestedPath = mediaRequest.current.path;
        mediaRequest.current = null;
        setBusyMedia(null);
        if (answer.sessionId) {
          setMediaRefusal(null);
          if (mediaNavigation.allows(requestedPath)) void navigate(`/w/${worldId}/artifacts/bench/${answer.sessionId}`);
        } else {
          setMediaRefusal(answer.reason ?? "The Bench could not be prepared.");
        }
      }),
    [navigate, worldId, mediaNavigation.allows],
  );

  const openMedia = (point: WorldChatPoint) => {
    if (!worldId || !conversationId || !point.media) return;
    if (point.media.sessionId) {
      void navigate(`/w/${worldId}/artifacts/bench/${point.media.sessionId}`);
      return;
    }
    const requestId = openWorldChatMedia(worldId, conversationId, point.id, point.revision);
    if (!requestId) return;
    mediaRequest.current = { requestId, candidateId: point.id, conversationId, path: mediaNavigation.path };
    setBusyMedia(point.id);
    setMediaRefusal(null);
  };

  useEffect(() => {
    if (!worldId || !conversationId) return;
    openWorldChat(worldId, conversationId);
    return () => openWorldChat(worldId, null);
  }, [worldId, conversationId]);

  const workspace = state?.worldChat ?? null;
  const createThread = (title: string, retry?: string) => {
    if (!worldId) return false;
    const requestId = retry ?? (presentation ? presentation.owner.value<string | null>(presentation.key, "createRequestId", null) : null) ?? crypto.randomUUID();
    presentation?.owner.trackCreateRequest(presentation.key, requestId);
    const sent = createWorldChat(worldId, title, requestId, context);
    if (!sent) presentation?.owner.deliverCreateResult({ worldId, requestId, detail: "The studio is disconnected. Your draft is retained." });
    return sent;
  };
  useEffect(() => {
    if (!opening || !worldId) return;
    const opened = workspace?.conversationId ?? null;
    if (!opened || opened === opening.was || opened !== conversationId) return;
    // Said only on a connection that can carry it (codex on PR 1232): a send that does not leave
    // keeps the line waiting for its thread, rather than dropping the wait to be made again.
    if (connection !== "open") return;
    if (opening.files) void attachHostFiles(worldChatAttachTarget(worldId, opened), opening.files).then(refusals => { setAttachmentTrouble(refusals); opening.onAttached?.(refusals); });
    else if (opening.attach) worldChatAttachFiles(worldId, opened);
    else {
      // The first line waits out the world's open as any line does (issue 3386); files need not.
      if (wait !== null) return;
      if (!checkText(opening.text)) { setMessage(current => current || opening.text); setOpening(null); return; }
      const requestId = sendWorldChat(worldId, opened, opening.text, [], opening.subject, opening.modelId, opening.replyOnly ?? false, undefined, opening.variant);
      if (requestId === null) return;
      opening.onSent?.(requestId, opened);
      if (languageModelId === opening.modelId && chatVariant === opening.variant) { setTurnModelId(undefined); setChatVariants({}); }
    }
    setOpening(null);
  }, [opening, worldId, workspace?.conversationId, conversationId, connection, languageModelId, chatVariant, wait]);
  const loaded = workspace && workspace.conversationId === conversationId ? workspace : null;
  const setLog = useReadsFromEnd();
  const readReplies = useReadReplies(loaded);
  const turnAttachments = (loaded?.attachments ?? []).slice(-20).filter(attachment => !omittedAttachments.has(attachment.id));
  const attachRefusals = useWorldChatRefusals(conversationId ?? undefined);
  const loadedRef = useRef(loaded);
  loadedRef.current = loaded;
  const progress = useWorldChatProgress(conversationId ?? undefined, loaded?.runStartedAt ?? null);
  const running = loaded?.runStatus === "running";
  const inputs = useConversationInputs(worldId, loaded, setMessage, (input, draft) => {
    if (languageModelId === input.modelId && chatVariant === input.variant) {
      setTurnModelId(undefined); setChatVariants({});
    }
    const ask = dock?.ask;
    if (ask?.draft && input.text === `${ask.text.slice(0, ask.text.length - ask.line.length).trimEnd()} ${draft.trim()}` &&
      JSON.stringify(input.subject) === JSON.stringify(ask.subject)) dock?.onAsk?.(null);
  });
  const failure = loaded?.lastFailure ?? null;

  /*
   * The handover fires once. `openWith` survives a re-render and a reload of this screen, so
   * without the latch a returning visit would say the same line again.
   */
  const handedOver = useRef(false);
  useEffect(() => {
    // Not handed over while the world is opening (issue 3386): the latch stays open until it can be.
    if (!openWith || handedOver.current || !worldId || !hasContext || wait !== null) return;
    /*
     * The latch is a per-mount ref, but `openWith` rides in history state, which outlives the
     * mount — so Back onto this screen replayed the opening line as a fresh paid turn
     * (review 2026-08-22). A line already visible in the thread has been handed over, whatever
     * the ref remembers.
     */
    const alreadySaid = (loaded?.messages ?? []).some((m) => m.role === "user" && m.text === openWith);
    if (alreadySaid || thread?.title === conversationTitle(openWith)) {
      handedOver.current = true;
      return;
    }
    handedOver.current = true;
    if (!checkText(openWith)) { setMessage(current => current || openWith); return; }
    if (conversationId) {
      sendWorldChat(worldId, conversationId, openWith, [], undefined, languageModelId, false, undefined, chatVariant);
      return;
    }
    setOpening({
      text: openWith,
      was: workspace?.conversationId ?? null,
      ...(languageModelId !== undefined ? { modelId: languageModelId } : {}),
      ...(chatVariant !== undefined ? { variant: chatVariant } : {}),
    });
    createThread(conversationTitle(openWith));
    // context is derived from route params and rebuilt each render; the latch above is what
    // makes this safe to leave out of the dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openWith, worldId, productionId, conversationId, wait]);

  /** Says one thing into the thread — the composer's draft, or a quick ask said as it stands. */
  /** True when the line went out; false when it was held back or the transport is down. */
  const say = (
    text: string,
    replyOnly = false,
    about: WorldChatSubject | undefined = subject,
    /** Told the request id, and the thread, once the line has gone — at once, or after the thread it opens. */
    onSent?: (requestId: string, conversationId: string) => void,
    /** The request a line lost on the way goes again under — or, opening a thread, its create. */
    again?: string,
  ): boolean => {
    if (!text || !worldId || !hasContext || presentation?.scopeMissing) return false;
    if (!checkText(text)) return false;
    // A second line said while the first is still opening its thread would open a second one,
    // and one said over a running turn starts a second turn the first can no longer stop.
    // Nor over a line just sent that the thread has not shown yet (codex on PR 1232): the runner
    // would refuse it as already working, and nothing would say so.
    // Nor while the world is still opening (issue 3386): the line would wait out the open unseen.
    // Nor over a line of the box's own still out (issue 3442): it is in the box until answered.
    if (opening || running || echo !== null || wait !== null || line.sending) return false;
    // Nor into a thread still loading (codex on PR 1232): with no sequence to watch, the line
    // could not be held as just sent, and the next would go out over it.
    if (conversationId && loaded === null) return false;
    /*
     * No thread yet: the first thing said opens one and is then said into it. Creating does not
     * take a turn — it only names the conversation — so without the send that follows, the
     * opening message became a title and the studio never answered it (turn 95).
     */
    if (!conversationId) {
      // Nothing is waited on for a create that never left (codex on PR 1232).
      // A create made again after it was lost goes under its first request, which the coordinator
      // makes at most once (codex on PR 1232).
      if (!createThread(conversationTitle(text), again)) return false;
      // The subject goes with it: the first thing said is the likeliest "move this earlier".
      setOpening({
        text,
        was: workspace?.conversationId ?? null,
        ...(about !== undefined ? { subject: about } : {}),
        ...(languageModelId !== undefined ? { modelId: languageModelId } : {}),
        ...(chatVariant !== undefined ? { variant: chatVariant } : {}),
        ...(replyOnly ? { replyOnly: true } : {}),
        ...(onSent !== undefined ? { onSent } : {}),
      });
      return true;
    }
    // Only the turn's explicit choice travels as an override. The coordinator resolves the
    // captured agent preference before the production default; sending the displayed fallback
    // here would promote that default above the agent and run a different model.
    const requestId = sendWorldChat(worldId, conversationId, text, turnAttachments.map(attachment => attachment.id), about, languageModelId, replyOnly, again, chatVariant);
    if (requestId === null) return false;
    setTurnModelId(undefined);
    setChatVariants({});
    onSent?.(requestId, conversationId);
    return true;
  };
  // A screen that asks Arke sends its words at once (turn 256): Plan with Arke, Draft with Arke and
  // Fix used to fill this box and wait for a second press.
  const [autoSend, setAutoSend] = useConversationState("autoSend", false);
  useEffect(() => {
    // Only once the box can take it: cleared while the thread was still loading, the words stayed in
    // the box unsent (installed 0.5.80).
    if (!autoSend || !message.trim() || !worldId || !hasContext || opening || running || echo !== null || wait !== null || line.sending || (conversationId && loaded === null)) return;
    setAutoSend(false);
    submit();
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = () => {
    const text = message.trim();
    if (!text || !worldId || !hasContext) return;
    // The field keeps its words while a thread is still opening; say() would drop them.
    if (opening) return;
    // And while the world is (issue 3386): queued or said, the line could not be taken yet.
    if (wait !== null) return;
    if (inputs.queueing) {
      const about = draftAsk?.subject ?? subject;
      const prefix = draftAsk ? draftAsk.text.slice(0, draftAsk.text.length - draftAsk.line.length).trimEnd() : dock?.subjectPrefix;
      inputs.sendNext({ text: prefix ? `${prefix} ${text}` : text, attachmentIds: turnAttachments.map(attachment => attachment.id),
        ...(about ? { subject: about } : {}), replyOnly: draftAsk?.replyOnly === true,
        ...(languageModelId ? { modelId: languageModelId } : {}), ...(chatVariant ? { variant: chatVariant } : {}) }, message);
      return;
    }
    const contextPrefix = draftAsk ? draftAsk.text.slice(0, draftAsk.text.length - draftAsk.line.length).trimEnd() : dock?.subjectPrefix;
    if (!checkText(contextPrefix === undefined ? text : `${contextPrefix} ${text}`)) return;
    // The words leave the box only once they have gone (codex on PR 1232): a line held back —
    // a turn running, one just sent — stays where the author typed it.
    // A line a menu press started is about the passage it was pressed on (codex on PR 1232).
    // Finished, it becomes an ask like any press (codex on PR 1232): said when the dock is free
    // and kept by the page until the coordinator takes it, so a refusal shows it as not sent
    // rather than losing what the author wrote.
    if (draftAsk !== null) {
      const prefix = draftAsk.text.slice(0, draftAsk.text.length - draftAsk.line.length).trimEnd();
      onAsk?.({ line: text, text: `${prefix} ${text}`, ...(draftAsk.subject !== undefined ? { subject: draftAsk.subject } : {}) });
      setMessage("");
      return;
    }
    const prefix = dock?.subjectPrefix;
    // Creating the thread is not sending its first turn, and sending is not being taken: the
    // words stay in the box until the coordinator has made them a turn (issue 3442), and are
    // there to send again, with what refused them, if it does not.
    const submitted = message;
    say(prefix === undefined ? text : `${prefix} ${text}`, false, subject,
      (requestId, into) => line.went(requestId, submitted, into));
  };

  /*
   * An ask handed in from the page — the chapter's selection menu. The page owns it (codex on PR
   * 1232): its words and passage were fixed at the press, and it stays with the page until it is
   * done with, so putting the dock away and bringing it back loses nothing. The dock says it when
   * it is free, exactly as a quick ask is said, and reports back through `onAsk`: sent (with its
   * request id), or done with.
   *
   * Taken or not is the coordinator's answer for that request id (`world-chat.send-result`),
   * given once the runner has made the line a turn, not a guess from the transcript. The store
   * keeps recent answers, so a dock brought back after its answer arrived still finds it. While
   * the connection holds, the answer always comes, however long admission takes, so it is waited
   * for; only a connection lost on the way loses it, and then the rejoined thread says. Not
   * taken, it is shown beside the prompts to be tried again or dismissed, never written over the
   * composer.
   *
   * A line that only starts an ask (`draft`) stays the page's too, until it is sent or another
   * press replaces it: the dock puts it in an empty composer — again after being brought back —
   * and sends what the author finishes with the passage it was pressed on, whatever is selected
   * by then.
   */
  const [focusRequest, setFocusRequest] = useState(0);
  const ask = dock?.ask;
  const onAsk = dock?.onAsk;
  const draftAsk = ask?.draft === true ? ask : null;
  const declinedAsk = ask?.declined === true ? ask : null;
  /*
   * A line just sent that the thread has not shown yet (codex on PR 1232): nothing here says a
   * turn is running, and a line released into that gap is refused by the runner as already
   * working. The store holds it by conversation until the coordinator's answer and the thread
   * say otherwise, so a dock put away and brought back in the gap still waits.
   */
  const echo = conversationId ? worldChatHolds[conversationId] ?? null : null;
  // A line to finish: the composer, if empty, and the caret either way — once per press, and
  // again when a dock brought back meets it, with whatever the author had typed so far (codex on
  // PR 1232), which the page keeps with the ask as they type.
  const seededFor = useRef<string | null>(null);
  useEffect(() => {
    if (draftAsk === null) {
      seededFor.current = null;
      return;
    }
    // By press, not by words (codex on PR 1232): the same line pressed again is a new press.
    const key = draftAsk.press ?? draftAsk.text;
    if (seededFor.current === key) return;
    seededFor.current = key;
    if (message.trim() === "") setMessage(draftAsk.typed ?? draftAsk.line);
    // Words already in the composer are what the ask now carries (codex on PR 1232): put away
    // before another keystroke, the dock would otherwise come back with only the menu's line.
    else if (message !== draftAsk.typed) onAsk?.({ ...draftAsk, typed: message });
    setFocusRequest((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftAsk]);
  useEffect(() => {
    if (draftAsk === null || seededFor.current !== (draftAsk.press ?? draftAsk.text) || message === (draftAsk.typed ?? draftAsk.line)) return;
    onAsk?.({ ...draftAsk, typed: message });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message]);
  // Said when the dock is free.
  // Read when the line goes, not when the callback was made (codex on PR 1232): a line said into
  // a thread it opened goes after that thread arrives, perhaps across a rejoin.
  const rejoinsRef = useRef(rejoins);
  rejoinsRef.current = rejoins;
  const conversationIdRef = useRef(conversationId);
  conversationIdRef.current = conversationId;
  // The global owner's refreshed ask can arrive after the opening has sent. Remember that
  // create request until its sent state catches up, so stale opening props cannot replay it.
  const sentOpening = useRef<string | null>(null);
  const sentAs = (pressed: DockAsk, openingRequest?: string) => (requestId: string) => {
    if (openingRequest !== undefined) sentOpening.current = openingRequest;
    const { again: _again, opening: _opening, answered: _answered, ...sent } = pressed;
    const into = loadedRef.current?.conversationId ?? conversationIdRef.current ?? "";
    onAsk?.({ ...sent, sent: { requestId, at: new Date().toISOString(), rejoins: rejoinsRef.current, conversationId: into } });
  };
  /*
   * One ask, one step at a time (codex on PR 1232). An ask moves through its life — waiting for
   * the dock, opening a thread, sent, answered — by one transition per render, decided from where
   * it stands now. Separate effects each took their step from the same render and wrote over one
   * another's result: an answer undone by a rejoin's bookkeeping, a retry undone by a restore.
   *
   * Sent, it is settled by the coordinator's answer for its request: taken is done with; not
   * taken is shown to be tried again. The answer is not durable — a connection lost between send
   * and answer loses it, even for a line the runner took — and no clock or rejoined transcript
   * can stand in for it: admission can be slow, and a rejoin snapshot can predate it. So after a
   * rejoin the coordinator is asked where the line stands, once per rejoin, and its answer
   * settles it. Opening a thread first, the ask says so: a dock put away before the thread
   * arrives comes back waiting for it rather than opening a second, and a create lost with the
   * connection — rejoined and still no thread — is made again under the same create, which the
   * coordinator makes at most once.
   */
  const askRef = useRef(ask);
  askRef.current = ask;
  const [answers, setAnswers] = useState(0);
  // Answers arrive between renders; noted, the transition reads them.
  useEffect(() => subscribeWorldChatSendResults((result) => {
    if (askRef.current?.sent?.requestId === result.requestId) setAnswers((n) => n + 1);
  }), []);
  useEffect(() => {
    if (ask === undefined || ask.draft === true || ask.declined === true) return;
    if (ask.sent !== undefined) {
      const answer = ask.answered ?? worldChatSendResult(ask.sent.requestId);
      if (answer === true) {
        onAsk?.(null);
      } else if (answer === false) {
        const { sent: _sent, ...refused } = ask;
        // The coordinator's own words for what refused it, while the store still holds the answer.
        const why = ask.why ?? worldChatSendAnswer(ask.sent.requestId)?.detail;
        onAsk?.({ ...refused, declined: true, ...(why !== undefined ? { why } : {}) });
      } else if (connection === "open" && rejoins !== ask.sent.rejoins && worldId) {
        askWorldChatSendStatus(worldId, ask.sent.conversationId, ask.sent.requestId);
        onAsk?.({ ...ask, sent: { ...ask.sent, rejoins } });
      }
      return;
    }
    if (ask.opening !== undefined) {
      if (connection === "open" && !conversationId && rejoins !== ask.opening.rejoins) {
        const { opening: lost, ...again } = ask;
        setOpening(null);
        onAsk?.({ ...again, again: lost.request });
      } else if (opening === null && sentOpening.current !== ask.opening.request) {
        setOpening({
          text: ask.text,
          was: ask.opening.was,
          ...(ask.subject !== undefined ? { subject: ask.subject } : {}),
          ...(ask.replyOnly === true ? { replyOnly: true } : {}),
          onSent: sentAs(ask, ask.opening.request),
        });
      }
      return;
    }
    // Waiting: said when the dock is free, and the world open (issue 3386).
    if (opening !== null || echo !== null || running || wait !== null || languageUnavailableReason !== undefined || connection !== "open") return;
    if (conversationId && loaded === null) return;
    const pressed = ask;
    const was = workspace?.conversationId ?? null;
    const opens = !conversationId;
    const request = opens ? pressed.again ?? crypto.randomUUID() : pressed.again;
    if (say(pressed.text, pressed.replyOnly === true, pressed.subject, sentAs(pressed, opens ? request : undefined), request) && opens) {
      onAsk?.({ ...pressed, opening: { was, rejoins: rejoinsRef.current, request: request! } });
    }
    // say and sentAs are rebuilt every render; where the ask stands and the dock's readiness are
    // what decide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask, answers, opening, echo, running, wait, languageUnavailableReason, connection, rejoins, conversationId, loaded === null, worldId]);

  const points = loaded?.points ?? [];
  const carriedPoints = points.filter((p) => p.kind === "point" && p.settled).length;
  /*
   * Every composer carries attach (turn 41's binding; review 2026-08-22 found this one did
   * not). Same wiring as World Chat: chips from the workspace, upload through the picker.
   * The first attachment opens the thread before invoking its private file picker, just as
   * the world composer does. No assistant turn is needed to start collecting references.
   */
  const attachChips = turnAttachments.map((a) => ({
    id: a.id,
    file: attachmentChipLabel(a),
    kind: a.kind,
    promoted: a.promoted,
  }));
  const attachProps = {
    attachments: attachChips,
    onRemoveAttachment: (id: string) => {
      if (worldId && conversationId) omitAttachment(worldId, conversationId, id, (loaded?.attachments ?? []).map(attachment => attachment.id));
    },
    refusals: [...attachmentTrouble, ...attachRefusals],
    ...(worldId ? { onAttachFiles: (files: readonly File[]) => {
      if (opening || running) return Promise.resolve(files.map(file => ({ name: file.name, reason: "Wait for the current turn to finish." })));
      if (conversationId) return attachHostFiles(worldChatAttachTarget(worldId, conversationId), files);
      if (!createThread("Production references")) return Promise.resolve(files.map(file => ({ name: file.name, reason: "The studio is disconnected. Attach the file again when it reconnects." })));
      return new Promise<readonly {name:string;reason:string}[]>(resolve => setOpening({ text: "", files, was: workspace?.conversationId ?? null, onAttached: resolve }));
    } } : {}),
    ...(worldId
      ? { onAttach: () => {
          if (opening || running) return;
          if (conversationId) worldChatAttachFiles(worldId, conversationId);
          else {
            setOpening({ text: "", attach: true, was: workspace?.conversationId ?? null });
            createThread("Production references");
          }
        } }
      : {}),
    ...(worldId && conversationId
      ? { onPromoteAttachment: (attachmentId: string) => promoteWorldChatAttachment(worldId, conversationId, attachmentId) }
      : {}),
  };
  const sceneDock = dock?.conversationFirst === true && ["scene", "shot", "stage", "takes"].includes(context.kind);
  // The model is a chip in the composer's row, beside attach and voice, in a dock and on the page
  // alike (design turn 190e); the models' own status is said only while there is something to say
  // about them. The scene dock only needs a picker to recover a missing model (issue 3868).
  const modelChip = productionId && (!sceneDock || missing) ? (
    <ModelChip
      state={state}
      value={effectiveLanguageModelId}
      set={modelSet || variantSet}
      onPick={(id) => {
        setReplacement(missing && id ? { missing, id } : undefined);
        setTurnModelId(missing ? undefined : id);
      }}
      variant={effectiveVariant}
      onVariant={(name) => {
        if (effortRef === undefined) return;
        setChatVariants((previous) => ({ ...previous, [effortRef]: name }));
        // A model nobody named has no session for an effort to apply to: choosing one names it.
        if (effectiveLanguageModelId === undefined) setTurnModelId(effortRef);
      }}
      // Every chat in this production stands in the picker's foot wherever the conversation can
      // remember a choice (design turn 195, rule 2; 195b): this chat's own model, or — with nothing
      // chosen here and nothing kept for the production — a known agent choice. Per-provider
      // defaults cannot identify the unpinned session's model. Only a kept choice offers Clear.
      {...((modelSet || (variantSet && effectiveLanguageModelId !== undefined) || (languageModelId === undefined && rememberedLanguageModel === undefined && effortRef !== undefined)) && worldId && languageUnavailableReason === undefined
        ? { onRemember: () => {
            const kept = languageModelId ?? effectiveLanguageModelId ?? effortRef;
            if (kept === undefined) return;
            // Only a model chosen here waits for its save to land; an effort alone leaves the model as it is.
            if (languageModelId !== undefined) setPendingRemember(kept);
            setProductionModel(worldId, productionId, "llm", kept, chatVariant);
          } }
        : {})}
      {...(rememberedLanguageModel !== undefined && worldId
        ? { onClear: () => { setProductionModel(worldId, productionId, "llm", null); setReplacement(undefined); setTurnModelId(undefined); setChatVariants({}); } }
        : {})}
    />
  ) : null;
  const modelStatus = productionId && !sceneDock && harnessModelsNeedAWord(state) ? <HarnessModelStatus state={state} /> : null;
  const chapterPanel = presentation?.inPanel && (subject?.kind === "chapter" || subject?.kind === "passage");
  const promptButtons = !dock?.prompts?.length ? null : <div className="fy-arke__prompts">
    {dock.prompts.map((entry) => {
      const prompt = typeof entry === "string" ? entry : entry.label;
      const replyOnly = typeof entry === "string" ? false : entry.replyOnly === true;
      const press = typeof entry === "string" ? undefined : entry.press;
      // A prompt says its subject; an explicit press keeps its own action (turns 128–129).
      return <button key={prompt} type="button" className="fy-arke__prompt"
        disabled={press === undefined && (opening !== null || running || echo !== null || wait !== null || languageUnavailableReason !== undefined)}
        onClick={() => press !== undefined ? press() : say(dock.subjectPrefix === undefined ? prompt : `${dock.subjectPrefix} ${prompt}`, replyOnly, subject)}>{prompt}</button>;
    })}
  </div>;
  const transcript = (
    <RefreshSceneCard.Provider value={title => setMessage(previous =>
      [previous.trimEnd(), "Read the current scene and prepare a fresh proposal for “" + title + "”. Keep the changes already applied."].filter(Boolean).join("\n"))}>
    <ConversationTranscript
      workspace={loaded}
      autoRead={readReplies.autoRead}
      running={running}
      progress={progress}
      failure={failure && !running ? failure : null}
      // Trying again is a turn, and waits out the world's open as a line does (issue 3386).
      canRetry={!wrapping && wait === null}
      frameRuns={state?.frameRuns ?? []}
      onSelectShot={onSelectShot}
      {...(dock?.shotLabel === undefined ? {} : { shotLabel: dock.shotLabel })}
      {...(dock?.about === undefined ? {} : { about: dock.about })}
      {...(worldId && conversationId ? { onStop: () => cancelWorldChat(worldId, conversationId) } : {})}
      {...(worldId && conversationId
        ? { onRetry: (turnId: string) => retryWorldChatTurn(worldId, conversationId, turnId) }
        : {})}
      {...(worldId
        ? {
            /* The bible card's Undo did nothing on every production-side thread (review
               2026-08-22): the button rendered unconditionally and this wrapper never passed
               the handler World Chat passes. */
            onUndoBible: (fromVersion: number) => restoreBible(worldId, fromVersion),
          }
        : {})}
      empty={
        thread && (!chapterPanel || !loaded) ? (
          <div className="fy-bubble--user">
            {thread.title}
            <div className="fy-bubble__note">{openingNote ?? "opening…"}</div>
          </div>
        ) : chapterPanel ? (
          <div className="fy-global-chat-welcome">
            <span className="fy-global-chat-welcome__mark" aria-hidden="true">a</span>
            <h3>{emptyLine}</h3>
            {promptButtons}
          </div>
        ) : (
          <div className="fy-bubble--gate">{emptyLine}</div>
        )
      }
    />
    </RefreshSceneCard.Provider>
  );

  const responsive = contextSummary !== undefined || historyPage !== undefined;
  const pageHeading = historyPage?.title ?? heading, pageEyebrow = historyPage?.subject ?? eyebrow;
  const pageSummary = contextSummary ?? historyPage?.subject;
  const notesHidden = notesCollapsed ?? (!!historyPage && points.length === 0 && !side);
  const pointCount = points.filter(point => point.kind === "point").length;
  const groups = groupPointsBySubject(points);
  const openCount = points.filter(point => point.kind === "question").length;
  const sideTitle = stagedTitle ?? "What it understood";
  const rail = <>
    <div className="fy-develop-side__head" style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
      <div style={{ font: "600 15px var(--font-sans)" }}>What it understood</div>
      <span className="fy-mono">{(compact ? pointCount : points.length) > 0 ? (compact ? pointCount : points.length) + " so far" : "no new notes"}</span>
    </div>
    <div className="fy-develop-side__points">
      {responsive && phone && <p className="fy-develop-side__summary">{pointCount} so far · saying more changes them</p>}
      <ConversationPoints points={points} empty={pointsEmpty ?? "Nothing understood yet."} onMedia={openMedia} busyId={busyMedia}
        {...(worldId && conversationId ? {
          onSave: (point: WorldChatPoint) => saveWorldChatPoint(worldId, conversationId, point.id, point.revision),
          onReject: (point: WorldChatPoint) => rejectWorldChatPoint(worldId, conversationId, point.id, point.revision),
        } : {})} />
      {loaded?.productionSetup?.status === "created" && <details className="fy-develop-setup">
        <summary>From production setup</summary>
        <p>The outline and open questions at creation. Current production records are in Overview and Scenes.</p>
        <ProductionSetupOutline draft={loaded.productionSetup.draft} sheetName={id => state?.world?.sheets.find(sheet => sheet.id === id)?.name ?? id} />
      </details>}
      {mediaRefusal && <div className="fy-panel__mediawhy" role="status">{mediaRefusal}</div>}
    </div>
    <WrapUp worldId={worldId} conversationId={conversationId} seq={loaded?.seq ?? null}
      carried={carriedPoints} status={loaded?.status ?? null} subjectKey={contextKey}
      wrapping={wrapping} onWrappingChange={setWrapping} brief={responsive && compact} />
  </>;
  if (dock && !historyPage) {
    // The dock keeps its own, narrower understanding: put away rather than dropped, because a
    // column this narrow cannot hold it open beside a transcript, and the wrap-up beneath it is
    // the only way a conversation becomes anything (turn 92). A conversation-first dock shows
    // neither until there is something to show. The Studio moves this one instance; it does not
    // replace it with the full page's rail.
    const dockRail = <>
      {pointsEmpty !== undefined && (!dock.conversationFirst || points.length > 0) && (
        <details className="fy-arke__points" open={pointsOpen} onToggle={(event) => setPointsOpen(event.currentTarget.open)}>
          <summary>
            What it understood <span className="fy-mono">{points.length > 0 ? points.length : "no new notes"}</span>
          </summary>
          <ConversationPoints points={points} empty={pointsEmpty} onMedia={openMedia} busyId={busyMedia}
            {...(worldId && conversationId ? {
              onSave: (point: WorldChatPoint) => saveWorldChatPoint(worldId, conversationId, point.id, point.revision),
              onReject: (point: WorldChatPoint) => rejectWorldChatPoint(worldId, conversationId, point.id, point.revision),
            } : {})} />
          {mediaRefusal && <div className="fy-panel__mediawhy" role="status">{mediaRefusal}</div>}
        </details>
      )}
      {!dock.conversationFirst || carriedPoints > 0 ? (
        <WrapUp worldId={worldId} conversationId={conversationId} seq={loaded?.seq ?? null}
          carried={carriedPoints} status={loaded?.status ?? null} subjectKey={contextKey}
          wrapping={wrapping} onWrappingChange={setWrapping} onRefused={() => setPointsOpen(true)} />
      ) : null}
    </>;
    const stagedDecision = loaded?.humanDecisions?.some((card) => card.worldId === worldId && card.body.control.kind === "proposal") ?? false;
    const strip = !dock.conversationFirst || side !== undefined || stagedDecision || points.length > 0 || carriedPoints > 0;
    return (
      <ProductionStudio world={state?.world} productionId={productionId} entry={context} workspace={loaded} docked understanding={dockRail} proposal={side}>
      <aside
        className="fy-arke"
        data-dock="conversation"
        data-conversation-first={dock.conversationFirst ? "true" : undefined}
      >
        <div className="fy-arke__head">
          {/* The slot stays whether or not there is a frame to show in it, so the title does
              not shift left the moment the subject is the scene, a board, or a frameless shot. */}
          <span className="fy-arke__thumb">
            {dock.thumbnail === undefined ? (sceneDock ? <Film size={24} /> : null) : <img src={dock.thumbnail.src} alt={dock.thumbnail.alt} />}
          </span>
          {dock.onToggleSubject === undefined ? (
            <span className="fy-arke__who">
              <span className="fy-arke__name">{dock.title}</span>
              <span className="fy-mono">{dock.subject}</span>
            </span>
          ) : (
            <button type="button" className="fy-arke__who" title="Switch between the shot and the whole scene" onClick={dock.onToggleSubject}>
              <span className="fy-arke__name">{dock.title}</span>
              <span className="fy-mono">{dock.subject}</span>
            </button>
          )}
          {/* As the hinge half (202) the model is the head's, and the composer keeps one line: its
              tools measure their row (model-chip.css), so beside the words they had no width. */}
          {half && modelChip}
          <StudioToggle />
          {dock.onPutAway === undefined ? null : (
            // As the hinge half (202) putting it away is closing the half: a 44 ×, not the pin.
            <IconButton className="fy-arke__pin" label={half ? "Close Arke" : "Unpin the assistant"} onClick={dock.onPutAway}>
              {half ? <X size={18} /> : <Pin size={13} />}
            </IconButton>
          )}
        </div>
        <div className="fy-arke__log" aria-live="polite" ref={setLog}>
          {transcript}
          {chapterPanel && (loaded?.messages.length ?? 0) > 0 && <div className="fy-global-chat-followups">{promptButtons}</div>}
        </div>
        {strip && <div className="fy-arke__strip"><StudioSidebar /></div>}
        <div className="fy-arke__foot">
          {modelStatus}
          {dock.subjectLine !== undefined && <div className="fy-mono fy-arke__subject">{dock.subjectLine}</div>}
          {declinedAsk !== null && (
            <div className="fy-mono fy-arke__declined" role="status">
              {/* What refused it first (issue 3442), as a line given back to the box says it. */}
              <span>Not sent · {declinedAsk.why === undefined ? declinedAsk.line : `${declinedAsk.why} · ${declinedAsk.line}`}</span>
              <button type="button" onClick={() => {
                // Only a line the coordinator says it did not take is shown here, so trying
                // again is a new request.
                const { sent: _sent, declined: _declined, why: _why, ...again } = declinedAsk;
                onAsk?.(again);
              }}>Try again</button>
              <button type="button" onClick={() => onAsk?.(null)}>Dismiss</button>
            </div>
          )}
          {!chapterPanel && promptButtons}
          {inputs.panel}
          {/* The scene dock has no model chip (design turn 143): the production's language model
              is chosen in Settings and remembered from the other docks, which keep theirs. */}
          <Composer
            value={message}
            onChange={setMessage}
            onSubmit={submit}
            placeholder={placeholder}
            {...(dock.conversationFirst ? {} : { agentLabel: "Arke" })}
            busy={running || opening !== null || echo !== null || line.sending}
            sendNext={inputs.queueing && opening === null && echo === null && wait === null && !line.sending}
            queuePaused={inputs.paused}
            busyLabel={opening !== null ? openingNote ?? "opening…" : "reading the world…"}
            {...(wait !== null ? { waiting: wait } : {})}
            {...(line.notSent !== null ? { notSent: line.notSent } : {})}
            focusRequest={focusRequest}
            disabledReason={presentation?.scopeMissing ? "Choose this page to restore the saved subject before sending." : languageUnavailableReason}
            onDictate={(text) => setMessage((prev) => (prev ? `${prev} ${text}` : text))}
            readReplies={readReplies.composer}
            {...(modelChip !== null && (!half || chapterPanel) ? { modelControl: modelChip } : {})}
            {...attachProps}
          />
          {/* Only a dock that departs from the promise says anything here (issue 1008). The
              promise itself — talking changes nothing, a change waits for a yes — is the rule
              the docks are built to, not a sentence repeated under every one of them. */}
          {dock.note !== undefined && <div className="fy-mono">{dock.note}</div>}
        </div>
      </aside>
      </ProductionStudio>
    );
  }

  return <ProductionStudio world={state?.world} productionId={productionId} entry={context} workspace={loaded} docked={false} conversationFirst={!!historyPage} understanding={rail} proposal={side}>
    <div className="fy-story__chat">
      {historyPage && phoneHeader ? <>
        <div className="fy-chat__phonehead">
          <IconButton label="Conversations" onClick={() => {
            const path = `/w/${worldId}/chat`, page = chatSurfaceForPage(state, path);
            if (page && presentation) { presentation.owner.close(); presentation.owner.select({ ...page, showList: true }); }
            void navigate(path);
          }}><ChevronLeft size={22} /></IconButton>
          <h1>{historyPage.title}</h1>
          <StudioCanvasPress />
        </div>
        <div className="fy-chat__phonesub"><span className="fy-chat__about">{historyPage.subject}</span></div>
      </> : (pageEyebrow || pageHeading) && <div className="fy-story__chathead">
        {pageEyebrow && <div className="fy-eyebrow-sm">{pageEyebrow}</div>}
        <div className="fy-story__heading">
          {pageHeading && <h1 className="fy-story__h1">{pageHeading}</h1>}
          {responsive && !phone && <Button variant="ghost" size="sm" aria-expanded={!notesHidden} onClick={() => setNotesCollapsed(!notesHidden)}>
            {notesHidden ? "Show notes" : "Hide notes"}
          </Button>}
        </div>
        {responsive && <StudioCanvasPress />}
      </div>}
      {responsive && compact && !historyPage && <button type="button" className="fy-develop-model" aria-haspopup="dialog" onClick={() => setModelsOpen(true)}>
        <Sparkle size={16} /><b>Story author · {authorLocation}</b>
        <span>in context: {pageSummary}</span><ChevronDown size={16} />
      </button>}
      <div className="fy-story__log" ref={setLog}>{transcript}</div>
      <HeldBar studioThread className={responsive ? "fy-develop-composer" : "fy-story-composer"} query={responsive ? PHONE_QUERY : "(max-width: 0px)"}>
        {responsive && phone && rail && (!historyPage || points.length > 0 || side) && <button type="button" className="fy-thread-peek" aria-haspopup="dialog" onClick={() => setSideOpen(true)}>
          <span><b>{sideTitle}{!side && " · " + pointCount + " so far"}</b><span>{side ? "Open the proposed changes" : [...groups.map(group => group.subject), ...(openCount ? [openCount + " still open"] : [])].join(" · ") || "Nothing understood yet"}</span></span><ChevronUp size={18} />
        </button>}
        {modelStatus}
        {inputs.panel}
        <Composer value={message} onChange={setMessage} onSubmit={submit} placeholder={responsive && compact && !historyPage ? "Keep shaping the story…" : placeholder}
          sendNext={inputs.queueing && wait === null && !line.sending} queuePaused={inputs.paused} {...(wait !== null ? { waiting: wait } : {})}
          {...(line.notSent !== null ? { notSent: line.notSent } : {})}
          agentLabel="Arke" busy={running || line.sending} busyLabel={line.sending ? "Sending…" : "reading the world…"} disabledReason={presentation?.scopeMissing ? "Choose this page to restore the saved subject before sending." : languageUnavailableReason}
          onDictate={text => setMessage(prev => prev ? prev + " " + text : text)} readReplies={readReplies.composer}
          {...(modelChip !== null ? { modelControl: modelChip } : {})} {...attachProps} />
        {(!responsive || !compact) && footer}
      </HeldBar>
    </div>
    <div className="fy-story__side" hidden={responsive && !phone && notesHidden}>
      <ResponsiveSheet sheet={responsive && phone} open={sideOpen} onClose={() => setSideOpen(false)} title={sideTitle} className="fy-develop-sheet">
        <StudioSidebar />
      </ResponsiveSheet>
    </div>
    <PageSheet open={responsive && compact && modelsOpen} onClose={() => setModelsOpen(false)} title="Story author" className="fy-develop-model-sheet">
      <p>In context: {pageSummary}</p>
    </PageSheet>
  </ProductionStudio>;
}

/**
 * Wrap-up: the end of a conversation, in one press (design turns 89, 92; corrected by 96).
 *
 * What is settled goes to the gate together and is **written**. This said "stage what is settled"
 * and promised an accept that would follow, which is not what happens: wrap-up commits, as the
 * coordinator's own comment says it must — "Accept all writes; it does not stage for a screen to
 * visit afterwards", because several changes staged against one base make the first accept
 * staleize the second. Verified end to end on 2026-08-21: one press moved season.json v1 to v2
 * and created story.json, with no proposal left standing.
 *
 * The staged rail beside a conversation is therefore for proposals something *else* staged — a
 * dashed episode tile, a hand edit — never for what this button produces.
 */
/**
 * A thread reads from its end (issue 1827). Nothing scrolled it, so a long thread opened at its
 * first line, 41,000 px above the answer a page had just opened Chat to show. It stays at its end
 * as answers come, unless the author has scrolled back to read, and a thread shown again after
 * being out of sight is put back at its end.
 */
export function useReadsFromEnd(): (element: HTMLDivElement | null) => void {
  const [log, setLog] = useState<HTMLDivElement | null>(null);
  const atEnd = useRef(true);
  useLayoutEffect(() => {
    if (log !== null && atEnd.current) log.scrollTop = log.scrollHeight;
  });
  useEffect(() => {
    if (log === null) return;
    const onScroll = () => {
      atEnd.current = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
    };
    log.addEventListener("scroll", onScroll, { passive: true });
    const shown = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      if (atEnd.current) log.scrollTop = log.scrollHeight;
    });
    shown?.observe(log);
    return () => {
      log.removeEventListener("scroll", onScroll);
      shown?.disconnect();
    };
  }, [log]);
  return setLog;
}

function WrapUp({
  worldId,
  conversationId,
  seq,
  carried,
  status,
  subjectKey,
  wrapping,
  onWrappingChange,
  onRefused,
  brief = false,
}: {
  worldId: string | undefined;
  conversationId: string | null;
  seq: number | null;
  carried: number;
  /** Which subject this button is drawn for; one thread serves several. */
  subjectKey: string;
  /** A wrap-up that landed closes the conversation; nothing else on this dock does. */
  status: WorldChatStatus | null;
  /* Lifted (review 2026-08-22): the transcript holds retry back while a wrap-up commits. */
  wrapping: boolean;
  onWrappingChange: (next: boolean) => void;
  /** A refusal answered this press; the dock opens the points the refusal names. */
  onRefused?: () => void;
  brief?: boolean;
}) {
  const setWrapping = onWrappingChange;
  /*
   * Per subject, for the same reason the wait is (codex, 2026-08-23).
   *
   * A single ref held whichever request was pressed last, so two overlapping wrap-ups made the
   * later one's id the only one anything could match. A refusal for the earlier subject then
   * failed to recognise itself, and that subject's button stayed disabled with nothing coming to
   * clear it. Refusals arrive keyed by conversation, and one conversation serves every subject
   * here, so the correlation has to live where the subject does.
   */
  const asked = useRef<Map<string, string>>(new Map());
  const refusal = useWorldChatWrapUpRefusal(conversationId ?? undefined);
  const refusedMine = refusal !== null && refusal.requestId === asked.current.get(subjectKey);
  /*
   * Both endings, and only the two of them (codex, 2026-08-23).
   *
   * A refusal used to be the only one, because a wrap-up was the last thing a conversation did:
   * it closed, the dock went, and a state that never reset never showed. A long season is written
   * in runs and wrapped between them, so the second press met a button still disabled and still
   * reading "Writing them…" from the first.
   *
   * Closing is the success half, not the sequence moving. Anything advances a sequence — saving a
   * point from the rail, a turn finishing elsewhere — so a seq check clears the wait while the
   * wrap-up is still committing and re-enables a button whose second press would land on top of
   * the first. A wrap-up that lands closes the conversation; nothing else here does.
   */
  useEffect(() => {
    if (wrapping && (refusedMine || status === "closed")) setWrapping(false);
  }, [wrapping, refusedMine, status]);
  /*
   * The refusal opens the points it points at (issue 909).
   *
   * A refusal names two points and asks which one comes first, and the points are under a
   * disclosure the dock keeps shut for room — so what the message asked about was the one
   * thing not on the screen.
   * Keyed to the attempt, not the callback: opened once per refusal, and a person who shuts it
   * again is not fighting an effect that reopens it on every render.
   */
  const refusedRequestId = refusedMine && refusal ? refusal.requestId : null;
  useEffect(() => {
    if (refusedRequestId !== null) onRefused?.();
  }, [refusedRequestId]);
  // A press that transmitted nothing has no answer coming, so the wait must never begin on one.
  return (
    <div className="fy-wrapup" style={{ display: "grid", gap: 8, marginTop: 14 }}>
      {brief && <span className="fy-wrapup__caption">writes settled notes</span>}
      <Button
        variant="primary"
        size="lg"
        disabled={carried === 0 || !worldId || conversationId === null || seq === null || wrapping}
        onClick={() => {
          if (!worldId || conversationId === null || seq === null) return;
          const attempt = wrapUpWorldChat(worldId, conversationId, seq);
          if (!attempt) return;
          asked.current.set(subjectKey, attempt);
          setWrapping(true);
        }}
      >
        {wrapping ? "Writing them…" : brief ? "Wrap up" : `Wrap up · write what is settled${carried > 0 ? ` · ${carried}` : ""}`}
      </Button>
      {/* A refused wrap-up wrote nothing, so the panel above is unchanged and says nothing about
          it. Without this line the press leaves no trace at all. */}
      {refusal && !wrapping && (
        <div className="fy-panel__refused" role="status">
          {refusal.detail}
        </div>
      )}
      {/* No caption under the button (turn 95). The panel above already shows what is settled and
          what is still a maybe, and the button's own disabled state is that same fact — a line
          restating both is one more thing to read on a screen whose whole job is the transcript. */}
    </div>
  );
}

/**
 * The rail in its second state: what one conversation settled, staged and waiting on a yes
 * (design turns 91, 92).
 *
 * One component for every level, because the decision is the same one at every level and drawing
 * it twice is how two versions of it drift. `Turn this into a proposal` is retired: by the time a
 * person is reading what the conversation settled it already is one, and a button converting a
 * noun into another noun names an implementation step rather than the decision being made. The
 * fields come from the gate's own per-target review, so this cannot claim a change the gate would
 * not make.
 */
export function StagedDecision({
  subject,
  staged,
  items,
  onAccepted,
  accept,
}: {
  worldId: string | undefined;
  /** Accept as the page needs it (see ConnectedProposalPanel); absent accepts the whole draft. */
  accept?: { label?: string; blocked?: string; pending?: boolean; onAccept?: (confirmSignature?: string) => void };
  /** What is being decided, in the words of the level — "season", "episode 03". */
  subject: string;
  staged: StagedProposal;
  /** A dock can name the concrete things this draft would touch instead of repeating its file. */
  items?: readonly { label: string; meta?: string }[];
  /**
   * Where accepting lands you (turn 91). Absent when this is docked beside the thing it decides
   * (turns 99, 100): you are already on it, and the change appears where it lives.
   */
  onAccepted?: () => void;
}) {
  const world = useStore().state?.world;
  if (!world || proposalDecisionOf(staged.proposal, world.conversations).mode !== "attended") return null;
  // Under the buttons goes a fact, never a promise (design turn 137): the things it would touch.
  return (
    <div aria-label={`Changes to ${subject}`} style={{ display: "grid", gap: 8 }}>
      <ConnectedProposalPanel
        staged={staged}
        onAccepted={onAccepted}
        {...(accept !== undefined ? { accept } : {})}
      />
      {items !== undefined && items.length > 0 && <div className="fy-mono">{items.map((item) => item.label).join(" · ")}</div>}
    </div>
  );
}

/**
 * Whether two entry contexts name the same thread. Compared field by field rather than by
 * identity: the context is rebuilt on every render from route params, so `===` never matches.
 */
function sameContext(a: WorldChatContext | undefined, b: WorldChatContext): boolean {
  if (!a || a.kind !== b.kind) return false;
  const key = (c: WorldChatContext) =>
    JSON.stringify([
      c.kind,
      "productionId" in c ? c.productionId : null,
      "episodeId" in c ? c.episodeId : null,
      "sceneId" in c ? c.sceneId : null,
      "shotId" in c ? c.shotId : null,
      "sessionId" in c ? c.sessionId : null,
    ]);
  return key(a) === key(b);
}

/**
 * What the conversation understood, as it understands it (design turn 89).
 *
 * Grouped by the subject each point is about, so a season being broken into episodes is watched
 * happening rather than discovered at wrap-up. These are soft: a point is thinking, not a
 * decision at the door — the staged-proposal rail beside a *details* screen is the other thing,
 * and the two must never be drawn as one.
 */
export function ConversationPoints({
  points,
  empty,
  onSave,
  onReject,
  onMedia,
  busyId,
}: {
  points: readonly WorldChatPoint[];
  empty: string;
  onSave?: (point: WorldChatPoint) => void;
  onReject?: (point: WorldChatPoint) => void;
  onMedia?: (point: WorldChatPoint) => void;
  busyId?: string | null;
}) {
  const groups = groupPointsBySubject(points);
  const open = points.filter((p) => p.kind === "question");
  if (groups.length === 0 && open.length === 0) {
    return (
      <div className="fy-panel">
        <div className="fy-emptycard">
          <div style={{ font: "400 13px/1.7 var(--font-sans)" }}>{empty}</div>
        </div>
      </div>
    );
  }
  return (
    <div className="fy-panel">
      {groups.map((group) => (
        <div key={group.key} className="fy-panel__group">
          <div className="fy-panel__grouphead">
            <span className="fy-panel__subject">{group.subject}</span>
            <span className="fy-mono">{group.kind}</span>
          </div>
          {group.items.map((point) => (
            <div key={point.id} className="fy-panel__point">
              <div className="fy-panel__pointtext">{point.text}</div>
              {point.media && <div className="fy-panel__mediabrief">{point.media.brief}</div>}
              <div className="fy-panel__pointacts">
                {point.media ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busyId === point.id || Boolean(point.media.blockedReason)}
                    onClick={() => onMedia?.(point)}
                  >
                    {busyId === point.id
                      ? "Preparing…"
                      : point.media.sessionId
                        ? "Open Bench"
                        : `Prepare ${point.media.medium}`}
                  </Button>
                ) : point.settled ? (
                  <Button variant="ghost" size="sm" disabled={busyId === point.id} onClick={() => onSave?.(point)}>
                    {busyId === point.id ? "Saving…" : "Save"}
                  </Button>
                ) : (
                  <span className="fy-panel__pointwhy">still a maybe</span>
                )}
                {onReject && (
                  <Button variant="ghost" size="sm" disabled={busyId === point.id} onClick={() => onReject(point)}>
                    Reject
                  </Button>
                )}
              </div>
              {point.media?.blockedReason && <div className="fy-panel__mediawhy">{point.media.blockedReason}</div>}
            </div>
          ))}
        </div>
      ))}
      {/* A question is not a claim about the production, so it is listed apart from what is. */}
      {open.length > 0 && (
        <div className="fy-panel__group fy-panel__group--open">
          <div className="fy-panel__grouphead">
            <span className="fy-panel__subject">Still open</span>
            <span className="fy-mono">{open.length} question{open.length === 1 ? "" : "s"}</span>
          </div>
          {open.map((point) => (
            <div key={point.id} className="fy-panel__point">
              <div className="fy-panel__pointtext">{point.text}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Points under the thing each is about; questions are pulled out and listed on their own. Grouped
 * by what the thing is, not what it is called: two scenes can share a title (issue 3093).
 */
export function groupPointsBySubject<P extends { kind: string; subject: string; subjectKey?: string; subjectKind: string }>(
  points: readonly P[],
): Array<{ key: string; subject: string; kind: string; items: P[] }> {
  const groups: Array<{ key: string; subject: string; kind: string; items: P[] }> = [];
  for (const point of points) {
    if (point.kind === "question") continue;
    const key = point.subjectKey ?? point.subject;
    const existing = groups.find((g) => g.key === key);
    if (existing) existing.items.push(point);
    else groups.push({ key, subject: point.subject, kind: point.subjectKind, items: [point] });
  }
  return groups;
}
