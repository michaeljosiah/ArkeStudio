import { VoiceConversation } from "../components/voice-conversation.js";
import { VoiceBackgroundActivity } from "../components/voice-background-activity.js";
import { GlobalWorldChatEntry } from "../components/global-chat.js";
import { AGENT_GRANT_MS, AGENT_STANDING_MS, WORLD_CHAT_INPUT_BOUNDS, agentSettingGrantKind, agentStandingGrantKind, isAgentSettingGrantKind, worldChatTextRefusal } from "@arke-studio/contracts";
import { chatSurfaceForPage } from "../lib/global-chat.js";
import { useClientRender } from "../components/production-studio-context.js";
import { useConversationPresentation, useConversationState, useGlobalChat, useConversationNavigationGuard } from "../components/global-chat-context.js";
import { lazy, Suspense, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import type { WorldBundle, WorldChatDeletionBlock, WorldChatLoaded, WorldChatSummary } from "@arke-studio/contracts";
import { HeldBar } from "../components/held-bar.js";
import { PageSheet } from "../components/page-sheet.js";
import { FOLD_QUERY, useCompact, useMediaQuery, usePhone } from "../lib/media-query.js";
import { relativeDate } from "../lib/format.js";
import { useReadReplies } from "../components/read-replies.js";
import { Composer } from "../components/composer.js";
import { useConversationInputs } from "../components/conversation-inputs.js";
import { ModelChip } from "../components/model-chip.js";
import { FoundingProgressCard } from "../components/genesis-readiness.js";
import { attachmentChipLabel, ConversationTranscript } from "../components/conversation.js";
import { omitAttachment, useOmittedAttachments } from "../lib/omitted-attachments.js";
import { useWorldChatWait } from "../components/world-opening.js";
import { useLineInFlight } from "../components/line-in-flight.js";
import { EmptyState } from "../components/layout.js";
import { Badge, Button, IconButton, cx } from "../components/ui.js";
import { BodyLayer } from "../components/body-layer.js";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, More, PanelLeft, Plus } from "../components/icons.js";
import { useOpenWorldGuard } from "../lib/selectors.js";
import {
  archiveWorldChat,
  setWorldChatInitiative,
  attachHostFiles,
  attachHostText,
  cancelWorldChat,
  restoreBible,
  deleteWorldChat,
  canAttachConversationFiles,
  retryWorldChatTurn,
  createWorldChat,
  dismissWorldChatRipples,
  openWorldChat,
  openWorldChatMedia,
  promoteWorldChatAttachment,
  sendWorldChat,
  unarchiveWorldChat,
  useStore,
  useWorldChatProgress,
  useWorldChatRipples,
  rejectWorldChatPoint,
  saveWorldChatPoint,
  subscribeWorldChatMediaOpened,
  useWorldChatRefusals,
  useWorldChatWrapUpRefusal,
  worldChatAttachFiles,
  worldChatAttachTarget,
  wrapUpWorldChat,
} from "../lib/store.js";

/**
 * World Chat (#70 phase 3, restaged by design 71): talking about a world, and seeing what was
 * heard.
 *
 * The design binds this to Genesis — the same split, the same composer, the same rail — so the
 * layout classes here are `fy-gate`'s, not new ones. That is not only tidiness: a creator who has
 * made a world already knows this shape, and a second nearly-identical split would teach them
 * that similar-looking screens behave differently.
 *
 * On phones, turn 164 restores a conversation list at `/chat`; opening a row or pressing New
 * enters the transcript, with its decisions in a sheet above the held composer.
 *
 * What 71 changed on larger screens is the way in. There used to be a list screen in front, and
 * every visit paid for it: arriving at World Chat meant choosing which conversation to read
 * before saying anything. The address is now a conversation nobody has said anything in yet, and
 * the conversations already had are a rail down the left that can be put away. One screen draws
 * both — `/chat` and `/chat/:conversationId` differ by what is in the middle, not by shape.
 *
 * The rule that shapes the rail is that a decision belongs where the point is. Save writes that
 * line to the world and Reject drops it, both from the rail on the right, and Accept all writes
 * what is left and closes the conversation. Talking still changes nothing — it is how a point
 * that is nearly right gets corrected.
 *
 * What did not change is who decides. Saving goes through the accept gate exactly as a reviewed
 * proposal does, so the history, the ripples and the change log are the same; the review is the
 * press. The one thing a press cannot decide is a proposal carrying an open choice — a question
 * only the person can answer — and those still wait on the approvals screen.
 */

/**
 * Conversations ordered by what they are still waiting on, not by when they were touched.
 *
 * Recency is the obvious order and the wrong one. A conversation whose proposals are sitting
 * unanswered is owed something; one that was merely opened yesterday is not. Sorting by time
 * would bury the first under the second on a busy day.
 */
export function byPendingConsequence(a: WorldChatSummary, b: WorldChatSummary): number {
  if (a.openProposalCount !== b.openProposalCount) return b.openProposalCount - a.openProposalCount;
  if (a.status !== b.status) {
    const rank = (s: WorldChatSummary["status"]) => (s === "open" ? 0 : s === "closed" ? 1 : 2);
    return rank(a.status) - rank(b.status);
  }
  if (a.pointCount !== b.pointCount) return b.pointCount - a.pointCount;
  return b.updatedAt.localeCompare(a.updatedAt);
}

/**
 * Why Delete is unavailable, in the length the menu has room for (R-50).
 *
 * Said in text beside the disabled item rather than in a tooltip. A reason only a mouse can reach
 * is not a reason, and this is the one place in the feature where the app says no to something
 * the person plainly meant.
 */
const WHY_NOT_DELETABLE: Record<WorldChatDeletionBlock, string> = {
  "active-run": "a turn is still running",
  "wrap-up-in-flight": "it is being turned into proposals",
  "unresolved-proposals": "its proposals are still waiting",
  "background-lookups": "its background lookups are still running",
  "pending-actions": "its actions are still waiting",
  "pending-inputs": "its messages are still waiting to send",
  "bench-references": "Bench still uses its attachment files",
  "bench-references-unavailable": "Bench references need recovery before deletion",
};

/**
 * The second line on a row, or nothing at all.
 *
 * The list this replaces said something under every title — `open · 4 points to decide`,
 * `closed · everything decided`. In a rail that is scanned rather than read, that is a permanent
 * second line spent on the state a person is not looking for. What survives is the one thing a
 * conversation can be owed: an answer.
 */
function whatItIsWaitingOn(row: WorldChatSummary): string | null {
  /*
   * "Waiting on you", not "a question": most are questions a press could not answer, but one
   * left by an accept that came back stale or unconfirmed is not — it wants a rebase or a look,
   * and sending somebody hunting for a question that does not exist is worse than saying less.
   */
  if (row.openProposalCount > 0) return `${row.openProposalCount} waiting on you`;
  return null;
}

/** What the menu on a row was opened for, and where to draw it. */
interface RowMenu {
  id: string;
  x: number;
  y: number;
  confirming: boolean;
}

/**
 * One row in the history rail: a title, what it is owed, and the way to everything else.
 *
 * The link stays a link and the menu button is its sibling, so keyboard order is row then menu
 * and neither has to swallow the other's click.
 */
function ConversationRow({
  worldId,
  row,
  current,
  open,
  onOpenMenu,
  onCloseMenu,
}: {
  worldId: string;
  row: WorldChatSummary;
  current: boolean;
  open: boolean;
  onOpenMenu: (menu: RowMenu) => void;
  onCloseMenu: () => void;
}) {
  const global = useGlobalChat(), { state } = useStore();
  const waiting = whatItIsWaitingOn(row);
  return (
    <div className={cx("fy-chatnav__row", current && "fy-chatnav__row--on")}>
      <Link to={`/w/${worldId}/chat/${row.id}`} className="fy-chatnav__item" onClick={event => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const surface = chatSurfaceForPage(state, `/w/${worldId}/chat/${row.id}`);
        if (global && surface) global.history(surface, false);
      }}>
        <span className={cx("fy-chatnav__title", row.status === "closed" && "fy-chatnav__title--closed")}>
          {row.title}
        </span>
        {row.agent && <Badge tone="outline">Your agent</Badge>}
        {waiting && <span className="fy-chatnav__waiting">{waiting}</span>}
      </Link>
      <span className="fy-chatnav__age">{relativeDate(row.updatedAt)}</span>
      <IconButton
        label="More"
        className={cx("fy-chatnav__more", open && "fy-chatnav__more--on")}
        aria-expanded={open}
        onClick={(e) => {
          if (open) {
            onCloseMenu();
            return;
          }
          // Measured on the press, because the menu is drawn outside the rail: the list scrolls,
          // and a menu positioned inside it is clipped at the first row past the fold.
          const at = e.currentTarget.getBoundingClientRect();
          onOpenMenu({ id: row.id, x: at.right - 190, y: at.bottom + 4, confirming: false });
        }}
      >
        <More size={14} />
      </IconButton>
    </div>
  );
}

/**
 * What a row can be told to do.
 *
 * Archive sits beside Delete rather than behind it because Archive is the answer whenever Delete
 * is refused — and Delete is refused for as long as a conversation's proposals are undecided,
 * which is most of the time it has done anything at all. A menu offering only the control that
 * will not work is a menu that reads as broken.
 *
 * Deleting confirms in place, two presses and no dialog, as archiving a world does. The second
 * press is the consent, and the sentence between them says what actually goes.
 *
 * Drawn as a child of the screen rather than of the rail. The rail carries an entrance animation
 * on `transform`, and an animated transform makes its element the containing block for anything
 * fixed inside it — which put this menu a rail's height below the row it belongs to, and shrank
 * the scrim that dismisses it to the width of the rail.
 */
export function RowMenuPanel({
  layer,
  worldId,
  row,
  menu,
  onOpenMenu,
  onCloseMenu,
}: {
  layer?: number;
  worldId: string;
  row: WorldChatSummary;
  menu: RowMenu;
  onOpenMenu: (menu: RowMenu) => void;
  onCloseMenu: () => void;
}) {
  const compact = useCompact();
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = panel.current;
    if (compact || !node) return;
    const bounds = node.getBoundingClientRect();
    node.style.left = `${Math.max(8, Math.min(menu.x, innerWidth - bounds.width - 8))}px`;
    node.style.top = `${Math.max(8, Math.min(menu.y, innerHeight - bounds.height - 8))}px`;
  }, [compact, menu.x, menu.y, menu.confirming]);
  const actions = <div className="fy-chatnav__menuactions">
        {menu.confirming ? (
          <>
            <div className="fy-chatnav__confirmsay">
              Delete this conversation? Its transcript, everything it understood and anything
              attached to it go for good, and proposals it produced can no longer be sent back
              here.
            </div>
            <div className="fy-chatnav__confirmacts">
              <Button
                variant="destructive"
                size="sm"
                onClick={() => {
                  deleteWorldChat(worldId, row.id);
                  onCloseMenu();
                }}
              >
                Delete
              </Button>
              <Button variant="ghost" size="sm" onClick={onCloseMenu}>
                Keep
              </Button>
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              className="fy-chatnav__menuitem"
              onClick={() => {
                if (row.status === "archived") unarchiveWorldChat(worldId, row.id);
                else archiveWorldChat(worldId, row.id);
                onCloseMenu();
              }}
            >
              {row.status === "archived" ? "Restore" : "Archive"}
            </button>
            <button
              type="button"
              className="fy-chatnav__menuitem"
              disabled={row.deletionBlock !== undefined}
              onClick={() => onOpenMenu({ ...menu, confirming: true })}
            >
              Delete
              {row.deletionBlock && (
                <span className="fy-chatnav__menuwhy">{WHY_NOT_DELETABLE[row.deletionBlock]}</span>
              )}
            </button>
          </>
        )}
  </div>;
  if (compact) return <PageSheet open title={row.title} onClose={onCloseMenu}>{actions}</PageSheet>;
  return <BodyLayer>
    <div className="fy-chatnav__scrim" style={layer === undefined ? undefined : { zIndex: layer }} onClick={onCloseMenu} />
    <div ref={panel} className="fy-chatnav__menu" style={{ left: menu.x, top: menu.y, ...(layer === undefined ? {} : { zIndex: layer + 1 }) }} role="menu">{actions}</div>
  </BodyLayer>;

}

/**
 * The conversations this world has had, beside the one being had now.
 *
 * 236px and untinted — the geometry the production rail already uses — because this is
 * navigation between conversations rather than the content of one. The tinted 470px rail on the
 * other side stays the only column holding something to decide.
 *
 * Put away it is 48px, and both its controls survive: starting a conversation is what the screen
 * is for and must not cost an expand first.
 */
export function HistoryRail({
  worldId,
  live,
  archived,
  currentId,
  phoneList = false,
  open,
  onToggle,
  onNew,
  menu,
  onOpenMenu,
  onCloseMenu,
}: {
  worldId: string;
  live: readonly WorldChatSummary[];
  archived: readonly WorldChatSummary[];
  currentId: string | undefined;
  phoneList?: boolean;
  open: boolean;
  onToggle: () => void;
  onNew: () => void;
  menu: RowMenu | null;
  onOpenMenu: (menu: RowMenu) => void;
  onCloseMenu: () => void;
}) {
  const [showArchived, setShowArchived] = useState(false);
  const rowProps = { worldId, onOpenMenu, onCloseMenu };
  return (
    <div className={cx("fy-chatnav", !open && "fy-chatnav--shut", phoneList && "fy-chatnav--screen")}>
      {phoneList ? <div className="fy-chatnav__phonehead">
        <div><div className="fy-hero__eyebrow">World Chat</div><h1>Conversations</h1></div>
        <Button variant="primary" onClick={onNew}><Plus size={16} />New</Button>
      </div> : <div className="fy-chatnav__head">
        {open && (
          <Button variant="outline" size="sm" className="fy-chatnav__new" onClick={onNew}>
            New conversation
          </Button>
        )}
        <IconButton label={open ? "Hide history" : "Show history"} onClick={onToggle}>
          <PanelLeft size={14} />
        </IconButton>
        {!open && (
          <IconButton label="New conversation" onClick={onNew}>
            <Plus size={14} />
          </IconButton>
        )}
      </div>}
      {open && (
        <>
          <div className="fy-chatnav__list">
            {live.map((row) => (
              <ConversationRow
                key={row.id}
                row={row}
                current={row.id === currentId}
                open={menu?.id === row.id}
                {...rowProps}
              />
            ))}
            {/* Archived conversations stay behind a disclosure rather than sinking quietly to the
                bottom of one list. Archiving has to visibly tidy, or nobody uses it — and it is
                the only thing available while a conversation's proposals are still undecided. */}
            {showArchived &&
              archived.map((row) => (
                <ConversationRow
                key={row.id}
                row={row}
                current={row.id === currentId}
                open={menu?.id === row.id}
                {...rowProps}
              />
              ))}
          </div>
          {archived.length > 0 && (
            <button
              type="button"
              className="fy-chatnav__group"
              aria-expanded={showArchived}
              onClick={() => setShowArchived((v) => !v)}
            >
              {showArchived ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              {`Archived · ${archived.length}`}
            </button>
          )}
        </>
      )}
    </div>
  );
}

/**
 * One point, and the two things that can now be done to it.
 *
 * The design this replaces had no controls on a point at all — deciding happened twice, and both
 * times about everything at once. That was right when a decision meant a whole conversation and
 * wrong in practice: a dozen points of which two are wrong took twelve to another screen to reject
 * two there. Save writes this line to the world; Reject drops it; talking still corrects it.
 *
 * A point that is not ready shows why instead of a Save it cannot honour. The reason is the same
 * one wrap-up would have given, said where it can be acted on rather than after the fact.
 */
function PointRow({
  point,
  busy,
  onSave,
  onReject,
  onMedia,
}: {
  point: {
    id: string;
    text: string;
    settled: boolean;
    kind: string;
    revision: number;
    groupId?: string;
    media?: { medium: "image" | "video"; brief: string; sessionId?: string; blockedReason?: string };
  };
  busy: boolean;
  onSave: () => void;
  onReject: () => void;
  onMedia: () => void;
}) {
  return (
    <div className="fy-panel__point">
      <div className="fy-panel__pointtext">{point.text}</div>
      {point.media && <div className="fy-panel__mediabrief">{point.media.brief}</div>}
      <div className="fy-panel__pointacts">
        {point.media ? (
          <Button variant="ghost" size="sm" disabled={busy || Boolean(point.media.blockedReason)} onClick={onMedia}>
            {busy ? "Preparing…" : point.media.sessionId ? "Open Bench" : `Prepare ${point.media.medium}`}
          </Button>
        ) : point.settled ? (
          <Button variant="ghost" size="sm" disabled={busy} onClick={onSave}>
            {busy ? "Saving…" : "Save"}
          </Button>
        ) : (
          <span className="fy-panel__pointwhy">
            {point.kind === "question" ? "still open" : "still a maybe"}
          </span>
        )}
        <Button variant="ghost" size="sm" disabled={busy} onClick={onReject}>
          Reject
        </Button>
      </div>
      {point.media?.blockedReason && <div className="fy-panel__mediawhy">{point.media.blockedReason}</div>}
    </div>
  );
}

/**
 * The first thing done in a conversation that does not exist yet.
 *
 * Nothing is created by arriving: a rail full of empty `New conversation` rows is the cost of
 * creating one per visit, and it is paid by everybody who ever opened the screen to read. So the
 * conversation is created by the first act — a sentence, a file, a pasted note — and that act is
 * held here until there is somewhere to put it.
 */
type Opening =
  | { kind: "new" }
  | { kind: "say"; text: string }
  | { kind: "pick" }
  | { kind: "files"; files: readonly File[] }
  | { kind: "note"; text: string };

export function WorldChatScreen() {
  const { worldId, conversationId } = useParams();
  const global = useGlobalChat(), client = useClientRender();
  if (global && client && worldId) return <GlobalWorldChatEntry worldId={worldId} conversationId={conversationId} />;
  return <WorldChatView />;
}

const SkillReview = lazy(() => import("../components/skill-review.js"));

export function WorldChatView({ embedded }: { embedded?: { worldId: string; conversationId?: string; onConversationChange(id: string): void } }) {
  const route = useParams(), presentation = useConversationPresentation();
  const mediaNavigation = useConversationNavigationGuard();
  const inPanel = presentation?.inPanel === true;
  const worldId = embedded?.worldId ?? route.worldId, conversationId = embedded ? embedded.conversationId : route.conversationId;

  useOpenWorldGuard(worldId);
  const { state, connection, rejoins } = useStore();
  /**
   * The world is still opening, so nothing said here can be taken yet (issue 3386). Send waits,
   * and the composer says what for; the words stay in the box until it can go.
   */
  const wait = useWorldChatWait(worldId);
  const navigate = useNavigate();
  const location = useLocation();
  const onChatPage = !embedded || location.pathname === `/w/${worldId}/chat` || location.pathname === `/w/${worldId}/chat/${conversationId}`;
  const phone = usePhone();
  const fold = useMediaQuery(FOLD_QUERY);
  const [understoodOpen, setUnderstoodOpen] = useState(false);
  const [composerFocusRequest, setComposerFocusRequest] = useState(0);
  const [notesVisible, setNotesVisible] = useState<boolean | null>(null);
  const notesId = useId();
  useEffect(() => { setNotesVisible(null); }, [conversationId]);
  useEffect(() => { setUnderstoodOpen(false); }, [phone, conversationId]);
  const [voiceActive, setVoiceActive] = useState(false);
  const [draft, setDraft] = useConversationState("draft", "");
  /** A line said here stays in the box until it is taken, and comes back if it is not (issue 3442). */
  const line = useLineInFlight({ worldId, draft, setDraft, connection, rejoins });
  const draftRef = useRef(draft);
  draftRef.current = draft;
  /**
   * Chips taken off the composer, kept with this conversation on this device.
   *
   * Removing a chip means "stop referring to this", not "delete it" — the file stays in the
   * conversation and anything already said about it stays checkable (§13.1). It is a choice about
   * what the next line carries, not a change to the conversation, whose unlink is scoped to a
   * message, so it is kept on the device rather than in the world. Not for the session alone
   * (issue 3419): fourteen files taken off came back after every restart and went with each line.
   */
  const dismissed = useOmittedAttachments(worldId, conversationId);
  /** Whether the history is shown. Kept for the visit, as the rail itself is. */
  const [historyOpen, setHistoryOpen] = useState(!fold);
  useEffect(() => { if (fold) setHistoryOpen(false); }, [fold, conversationId]);
  /** The row whose menu is open, held here so the menu can be drawn clear of the rail. */
  const [menu, setMenu] = useState<RowMenu | null>(null);
  const refusals = useWorldChatRefusals(conversationId);
  const wrapUpRefusal = useWorldChatWrapUpRefusal(conversationId);
  const rippleNotice = useWorldChatRipples(conversationId);
  /** Set while a wrap-up is in flight, so the button cannot be pressed twice into the same log. */
  const [wrappingUp, setWrappingUp] = useConversationState("wrappingUp", false);
  // Saving the last point can empty the notes before its result arrives. Reveal that news
  // even if notes were collapsed, so a ripple waiting for Dismiss cannot strand navigation.
  useEffect(() => {
    if (rippleNotice || (wrapUpRefusal && !wrappingUp)) setNotesVisible(true);
  }, [rippleNotice, wrapUpRefusal, wrappingUp]);
  /**
   * Points with a decision in flight.
   *
   * Held per point rather than for the rail, because deciding one is no reason to freeze the
   * other eleven — the whole change is that these are separate decisions. Cleared when the
   * workspace comes back, which is the only thing that knows whether the point survived.
   */
  const [busyPoints, setBusyPoints] = useState<string[]>([]);
  const mediaRequests = useRef(new Map<string, { candidateId: string; path: string }>());
  const [mediaRefusal, setMediaRefusal] = useState<string | null>(null);
  /** The act waiting on a conversation to exist, and what was open when it was asked for. */
  const [opening, setOpening] = useConversationState<{ act: Opening; wasOpen: string | null; onAttached?: (refusals: readonly { name: string; reason: string }[]) => void } | null>("opening", null);
  useLayoutEffect(() => { presentation?.owner.holdOpening(presentation.key, opening !== null); }, [presentation?.owner, presentation?.key, opening]);
  /** Named refusals survive remounting while a first attachment waits for its conversation. */
  const [deferredTrouble, setDeferredTrouble] = useConversationState<readonly { name: string; reason: string }[]>("worldAttachmentTrouble", []);
  const checkText = (text: string) => {
    const reason = worldChatTextRefusal(text);
    setDeferredTrouble(previous => {
      const rest = previous.filter(item => item.name !== "Message");
      return reason ? [...rest, { name: "Message", reason }] : rest.length === previous.length ? previous : rest;
    });
    return reason === null;
  };

  const world = state?.world;
  const row = world?.conversations.find((c) => c.id === conversationId);
  // A paired agent's own thread (SPEC-067): what it read, recorded. Nobody else writes in it.
  const agentThread = row?.agent !== undefined;
  // Ending a grant is the owner's, over the desktop's private bridge (SPEC-067 R-25, R-35). A
  // browser or a paired phone has no such bridge, and so no End; the line still shows.
  const ownerBridge = typeof window === "undefined" ? undefined : window.arke?.agentAccess;
  const endGrant = ownerBridge ? (grantId: string) => { void ownerBridge({ kind: "end-grant", grantId }).catch(() => {}); } : undefined;
  useEffect(() => {
    if (!embedded && row?.entryContext?.kind === "production-setup") {
      void navigate(`/w/${worldId}/productions/setup/${row.id}`, { replace: true });
    }
  }, [row?.entryContext?.kind, row?.id, worldId, navigate]);

  // Ask for the workspace on arrival and release it on the way out, so a session that visits
  // twenty conversations still holds one. A new conversation has none to ask for.
  useEffect(() => {
    if (!worldId || !conversationId) return;
    openWorldChat(worldId, conversationId);
    return () => openWorldChat(worldId, null);
  }, [worldId, conversationId]);

  // The workspace — transcript, receipts and points — is loaded by id rather than carried in the
  // world snapshot, because opening a world must not cost every conversation ever had.
  const workspace = state?.worldChat ?? null;
  const loaded = workspace && workspace.conversationId === conversationId ? workspace : null;
  const readReplies = useReadReplies(loaded, voiceActive);
  // Gated on the run's own start so a label from the previous turn is not shown for this one.
  const progress = useWorldChatProgress(conversationId, loaded?.runStartedAt ?? null);
  const opened = workspace?.conversationId ?? null;

  useEffect(() => {
    mediaRequests.current.clear();
    setMediaRefusal(null);
  }, [conversationId]);

  useEffect(
    () =>
      subscribeWorldChatMediaOpened((answer) => {
        const request = mediaRequests.current.get(answer.requestId);
        if (!request || answer.conversationId !== conversationId || answer.worldId !== worldId) return;
        mediaRequests.current.delete(answer.requestId);
        setBusyPoints((points) => points.filter((id) => id !== request.candidateId));
        if (answer.sessionId) {
          setMediaRefusal(null);
          if (mediaNavigation.allows(request.path)) void navigate(`/w/${worldId}/artifacts/bench/${answer.sessionId}`);
        } else {
          setMediaRefusal(answer.reason ?? "The Bench could not be prepared.");
        }
      }),
    [conversationId, navigate, worldId, mediaNavigation.allows],
  );

  /**
   * The conversation arriving is what the held act was waiting for.
   *
   * Creating is the coordinator's job, so the new id does not exist here yet — but the create
   * handler opens the conversation as it finishes, so the workspace arriving in state is the
   * signal. It has to be a *different* workspace than the one open when the act was held: a
   * screen arrived at with somebody else's conversation still loaded would otherwise take the
   * message meant for a new one and put it in that.
   *
   * The create and the act stay two frames. Related frames sent in one tick race, and the second
   * would reach the coordinator before the conversation it names exists.
   */
  useEffect(() => {
    if (!opening || !worldId) return;
    if (connection !== "open") {
      // Nothing was transmitted, or the answer went with the socket. The draft is still here.
      const names = opening.act.kind === "files" ? opening.act.files.map(file => file.name) : opening.act.kind === "note" ? ["pasted-note.txt"] : [];
      const refused = names.map(name => ({ name, reason: "The studio is disconnected. Attach or paste again after reconnecting." }));
      setDeferredTrouble(refused); opening.onAttached?.(refused);
      setOpening(null);
      return;
    }
    if (!opened || opened === opening.wasOpen) return;
    if (embedded && opened !== embedded.conversationId) return;
    const act = opening.act;
    // A first line waits out the world's open as any line does (issue 3386); its files need not.
    if (act.kind === "say" && wait !== null) return;
    if (act.kind === "say") {
      if (!checkText(act.text)) { setOpening(null); return; }
      const requestId = sendWorldChat(worldId, opened, act.text);
      if (requestId === null) return;
      // In the box until the coordinator takes it (issue 3442), as any line is.
      line.went(requestId, draftRef.current, opened);
    } else if (act.kind === "pick") {
      worldChatAttachFiles(worldId, opened);
    } else if (act.kind === "files") {
      void attachHostFiles(worldChatAttachTarget(worldId, opened), act.files).then(refusals => { setDeferredTrouble(refusals); opening.onAttached?.(refusals); });
    } else if (act.kind === "note") {
      void attachHostText(worldChatAttachTarget(worldId, opened), act.text, "pasted-note.txt").then(
        refusals => { setDeferredTrouble(refusals); opening.onAttached?.(refusals); },
      );
    }
    setOpening(null);
    if (embedded) embedded.onConversationChange(opened);
    else navigate(`/w/${worldId}/chat/${opened}`, { replace: true });
  }, [opening, opened, worldId, connection, navigate, wait]);

  /**
   * Start one. No title is asked for: nobody knows what a conversation is about before having
   * it, and the coordinator names it from the opening sentence anyway.
   */
  const hold = (act: Opening, onAttached?: (refusals: readonly { name: string; reason: string }[]) => void) => {
    const refuse = (reason: string) => {
      const names = act.kind === "files" ? act.files.map(file => file.name) : act.kind === "note" ? ["pasted-note.txt"] : [];
      const refused = names.map(name => ({ name, reason })); setDeferredTrouble(refused); onAttached?.(refused);
    };
    if (!worldId || opening) { refuse("Wait for the conversation to finish starting, then attach or paste again."); return; }
    setOpening({ act, wasOpen: opened, onAttached });
    const requestId = (presentation ? presentation.owner.value<string | null>(presentation.key, "createRequestId", null) : null) ?? crypto.randomUUID();
    presentation?.owner.trackCreateRequest(presentation.key, requestId);
    if (!createWorldChat(worldId, "New conversation", requestId, presentation?.owner.getSnapshot().selected?.entry)) {
      refuse("The studio is disconnected. Attach or paste again after reconnecting.");
      setOpening(null);
      presentation?.owner.deliverCreateResult({ worldId, requestId, detail: "The studio is disconnected. Your draft is retained." });
    }
  };

  /*
   * A decision on one point. Save writes it; Reject drops it. Both send the revision the rail is
   * showing, so a point corrected by talking since is refused rather than acted on as it was.
   */
  const decide = (point: { id: string; revision: number; groupId?: string }, action: "save" | "reject") => {
    if (!worldId || !conversationId) return;
    /*
     * A grouped point writes its siblings too, so the request carries what the rail was showing
     * for each of them. Checking only the point that was pressed would let a sibling corrected in
     * another window be written unseen, as part of a save nobody made about it.
     */
    const members = point.groupId
      ? points.filter((p) => p.groupId === point.groupId).map((p) => ({ candidateId: p.id, revision: p.revision }))
      : [];
    const sent =
      action === "save"
        ? saveWorldChatPoint(worldId, conversationId, point.id, point.revision, members) !== null
        : rejectWorldChatPoint(worldId, conversationId, point.id, point.revision, members);
    if (sent) setBusyPoints((prev) => [...prev, point.id]);
  };

  const openMedia = (point: { id: string; revision: number; media?: { sessionId?: string } }) => {
    if (!worldId || !conversationId) return;
    if (point.media?.sessionId) {
      void navigate(`/w/${worldId}/artifacts/bench/${point.media.sessionId}`);
      return;
    }
    const requestId = openWorldChatMedia(worldId, conversationId, point.id, point.revision);
    if (!requestId) return;
    mediaRequests.current.set(requestId, { candidateId: point.id, path: mediaNavigation.path });
    setBusyPoints((points) => [...points, point.id]);
    setMediaRefusal(null);
  };

  /*
   * The workspace arriving is the answer: whatever it now holds is what survived the decision.
   *
   * A refusal is an answer too, and several arrive without appending anything to the conversation
   * — a readiness that moved, a staging that was refused. The sequence is then unchanged and a
   * point would sit on "Saving…" until something unrelated happened, so the refusal clears it as
   * surely as a new sequence does.
   */
  useEffect(() => {
    setBusyPoints([]);
  }, [loaded?.seq, wrapUpRefusal]);

  const closed = loaded?.status === "closed";
  /** The attempt this window made, if any: an answer naming another one is somebody else's. */
  const [asked, setAsked] = useConversationState<string | null>("wrapUpAsked", null);
  /** A mixed Accept all shows its landed ripples here before carrying its unanswered point away. */
  const [proposalsAfterNews, setProposalsAfterNews] = useConversationState("proposalsAfterNews", false);
  const refusedMine = wrapUpRefusal !== null && wrapUpRefusal.requestId === asked;
  /**
   * Go to the proposals once there are proposals to go to.
   *
   * This used to navigate on the click itself. That reads well when the wrap-up works and lies
   * when it does not: the coordinator can refuse — the conversation moved on, nothing is settled
   * enough, a change would not write — and the screen had already left for an approvals list that
   * was empty, which is indistinguishable from a button that does nothing. Closing is the
   * coordinator's own signal that every proposal is durable (R-42a), so it is the thing to wait
   * for. The wait is a few file writes, not a model call.
   *
   * The connection ends the *waiting look* but not the errand. A socket that drops mid-wrap-up
   * takes the answer with it, and leaving the button on "Writing them…" for the rest of the
   * session is the failure this whole change is about — but the coordinator may well have
   * finished, and the closed workspace that proves it arrives on the next connection. So the
   * asking is remembered with its conversation across remounting and reconnection.
   */
  useEffect(() => {
    if (!worldId) return;
    if (asked && closed) {
      setAsked(null);
      setWrappingUp(false);
      /*
       * Only when something is actually waiting.
       *
       * Accept all writes; it no longer stages for a screen to visit afterwards, so being taken
       * to an empty approvals list would be the app performing a step it had just removed. What
       * can still be waiting is a proposal carrying an open choice — a question only the person
       * can answer — and that is worth going to, because it is the one thing this press could
       * not decide for them.
       */
      if (onChatPage && (row?.openProposalCount ?? 0) > 0) {
        if (rippleNotice) setProposalsAfterNews(true);
        else navigate(`/w/${worldId}/proposals`);
      }
    } else if (proposalsAfterNews && !rippleNotice && (row?.openProposalCount ?? 0) > 0) {
      setProposalsAfterNews(false);
      if (onChatPage) navigate(`/w/${worldId}/proposals`);
    } else if (wrappingUp && (refusedMine || connection !== "open")) {
      setWrappingUp(false);
    }
  }, [wrappingUp, asked, proposalsAfterNews, closed, refusedMine, connection, worldId, navigate, row?.openProposalCount, rippleNotice, onChatPage]);

  const rows = useMemo(
    () => [...(world?.conversations ?? [])].sort(byPendingConsequence),
    [world?.conversations],
  );
  const live = useMemo(() => rows.filter((r) => r.status !== "archived"), [rows]);
  const archived = useMemo(() => rows.filter((r) => r.status === "archived"), [rows]);
  // A conversation deleted in another window takes its menu with it rather than leaving one
  // standing over a row that is gone.
  const menuRow = menu ? rows.find((r) => r.id === menu.id) : undefined;
  // Above the return: a hook skipped while the world loads changes the hook order once it arrives.
  const inputs = useConversationInputs(worldId, loaded, setDraft);

  if (!world) return null;
  /**
   * Missing means missing from both.
   *
   * The row and the workspace arrive by different routes, so one can lag the other by a frame —
   * and the workspace is the better authority: it was loaded by this id and came back. Declaring
   * the conversation gone because the *summary list* had not caught up is how somebody who has
   * just created one is told it does not exist.
   */
  const missing = conversationId !== undefined && !row && !loaded;
  const points = loaded?.points ?? [];
  const groups = groupBySubject(points);
  const openThreads = points.filter((p) => p.kind === "question");
  const carried = points.filter((p) => p.kind === "point" && p.settled).length;
  const notesFeedback = rippleNotice ? "What changed elsewhere"
    : wrapUpRefusal && !wrappingUp ? "Review needed"
    : mediaRefusal ? "Media could not open" : null;
  const running = loaded?.runStatus === "running";
  const failure = loaded?.lastFailure;
  const starting = opening !== null;
  /**
   * Attachments are private to this conversation, and the chips say which are readable.
   * An image can be attached and referred to; it cannot be quoted, and the chip should not
   * suggest otherwise (§13.2).
   *
   * The newest a line may carry, as Builder Chat and setup offer them (issue 3419): a line sent
   * with more was refused by the coordinator as a request it could not read, after the box had
   * already cleared, so a conversation past twenty files lost every line said into it.
   */
  const chips = (loaded?.attachments ?? [])
    .slice(-WORLD_CHAT_INPUT_BOUNDS.attachments)
    .filter((a) => !dismissed.has(a.id))
    .map((a) => ({
      id: a.id,
      file: attachmentChipLabel(a),
      kind: a.kind,
      promoted: a.promoted,
    }));

  const understoodBody = (
    <div className="fy-panel__body">
      {points.length === 0 ? (
        <div className="fy-panel__empty">Nothing understood yet.</div>
      ) : (
        <>
          {groups.map((group) => (
            <div key={group.key} className="fy-panel__group">
              <div className="fy-panel__grouphead">
                <div className="fy-panel__subject">{group.subject}</div>
                <div className="fy-panel__kind">{group.kind}</div>
              </div>
              {group.items.map((p) => (
                <PointRow
                  key={p.id}
                  point={p}
                  busy={busyPoints.includes(p.id) || running || wrappingUp}
                  onSave={() => decide(p, "save")}
                  onReject={() => decide(p, "reject")}
                  onMedia={() => openMedia(p)}
                />
              ))}
            </div>
          ))}
          {openThreads.length > 0 && (
            <div className="fy-panel__group fy-panel__group--open">
              <div className="fy-panel__grouphead">
                <div className="fy-panel__subject">Still open</div>
                <div className="fy-panel__kind">not settled</div>
              </div>
              {openThreads.map((p) => (
                <PointRow
                  key={p.id}
                  point={p}
                  busy={busyPoints.includes(p.id) || running || wrappingUp}
                  onSave={() => decide(p, "save")}
                  onReject={() => decide(p, "reject")}
                  onMedia={() => openMedia(p)}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
  const acceptAll = (
    <Button
      variant="primary"
      size="lg"
      disabled={carried === 0 || loaded === null || running || wrappingUp}
      onClick={() => {
        if (!worldId || !loaded) return;
        // Waiting only on a command that was actually sent. A press made after the socket
        // dropped transmits nothing, and nothing can then arrive to end the wait — the
        // button would sit on "Writing them…" for the rest of the session.
        //
        // No confirmation sheet, and no navigation yet either: an earlier design had a
        // sheet here that said less than the screen it stood in front of, and the version
        // after it left for the proposals before knowing there were any. The effect above
        // goes when the conversation closes.
        const attempt = wrapUpWorldChat(worldId, conversationId!, loaded.seq);
        if (!attempt) return;
        setAsked(attempt);
        setWrappingUp(true);
      }}
    >
      {wrappingUp ? "Writing them…" : `Accept all${carried > 0 ? ` · ${carried}` : ""}`}
    </Button>
  );
  const decisionNotices = <>
    {wrapUpRefusal && !wrappingUp && (
      <div className="fy-panel__refused" role="status">
        {wrapUpRefusal.detail}
      </div>
    )}
    {rippleNotice && (
      <div className="fy-panel__refused" role="status">
        <strong>What changed elsewhere</strong>
        {rippleNotice.items.map((item, index) => (
          <div key={`${item.kind}:${index}`}>{item.summary}</div>
        ))}
        <Button variant="ghost" onClick={() => dismissWorldChatRipples(conversationId!)}>
          Dismiss
        </Button>
      </div>
    )}
  </>;
  // Listen and Copy sit under each reply on every width now (design turn 183), so the options
  // sheet's copy of every reply — the phone's only way to them — is gone.
  const rowMenu = menuRow && <RowMenuPanel worldId={worldId!} row={menuRow} menu={menu!}
    onOpenMenu={setMenu} onCloseMenu={() => setMenu(null)} />;
  if (phone && !conversationId && !inPanel) return <div data-screen="world-chat" className="fy-chat__listpage">
    <HistoryRail worldId={worldId!} live={live} archived={archived} currentId={undefined} phoneList open onToggle={() => {}}
      onNew={() => hold({ kind: "new" })} menu={menu} onOpenMenu={setMenu} onCloseMenu={() => setMenu(null)} />
    {starting && <div role="status">Starting…</div>}{rowMenu}
  </div>;

  return (
    <div
      data-screen={conversationId ? "world-chat-conversation" : "world-chat"}
      className={cx("fy-chat__wrap", embedded && "fy-chat__wrap--embedded")}
    >
      <div className="fy-gate">
        {fold && historyOpen && <button className="fy-chatnav__drawer-scrim" aria-label="Close history" onClick={() => setHistoryOpen(false)} />}
        {!phone && <HistoryRail
          worldId={worldId!}
          live={live}
          archived={archived}
          currentId={conversationId}
          open={historyOpen}
          onToggle={() => setHistoryOpen((v) => !v)}
          onNew={() => {
            const surface = chatSurfaceForPage(state, `/w/${worldId}/chat`);
            if (presentation && surface) presentation.owner.startNew(surface);
            navigate(`/w/${worldId}/chat`);
          }}
          menu={menu}
          onOpenMenu={setMenu}
          onCloseMenu={() => setMenu(null)}
        />}

        <div className="fy-gate__main">
          {agentThread && loaded?.agentGrants?.length ? <AgentGrantLines grants={loaded.agentGrants} {...(endGrant ? { onEnd: endGrant } : {})} /> : null}
          {agentThread && loaded?.agentDecisions?.length ? <AgentDecisionLines decisions={loaded.agentDecisions} actions={loaded.actions} /> : null}
          {phone ? <>
            <div className="fy-chat__phonehead">
              <IconButton label="Conversations" onClick={() => navigate(`/w/${worldId}/chat`)}><ChevronLeft size={22} /></IconButton>
              <h1>{row?.title ?? "New conversation"}</h1>
              {agentThread && <Badge tone="outline">Your agent</Badge>}
              {row && <IconButton label="Conversation options" onClick={() => setMenu({ id: row.id, x: 0, y: 0, confirming: false })}><More size={20} /></IconButton>}
            </div>
            <div className="fy-chat__phonesub">
              {row?.entryContext && row.entryContext.kind !== "world" && <div className="fy-chat__about">{aboutLabel(row.entryContext, world)}<ChevronDown size={14} /></div>}
              {loaded && conversationId && worldId && <details className="fy-chat__mode">
                <summary>{loaded.initiative === "assist" ? "Assist" : loaded.initiative === "develop" ? "Develop" : "Collaborate"}<ChevronDown size={14} /></summary>
                <div role="group" aria-label="How eagerly the studio proposes">
                  {([['assist', 'Assist', 'Follow your lead'], ['collaborate', 'Collaborate', 'Propose the next step together'], ['develop', 'Develop', 'Explore and develop ideas']] as const).map(([value, label, explanation]) =>
                    <button key={value} type="button" aria-pressed={loaded.initiative === value} onClick={(event) => {
                      setWorldChatInitiative(worldId, conversationId, value);
                      event.currentTarget.closest('details')?.removeAttribute('open');
                    }}>{label}<span>{explanation}</span></button>)}
                  <p>Nothing lands without your acceptance.</p>
                </div>
              </details>}
            </div>
          </> : <>
          <div className="fy-gate__head">
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="fy-eyebrow-sm">WORLD CHAT</div>
              <h1 className="fy-story__h1">{row?.title ?? "New conversation"}</h1>
            </div>
            {agentThread && <Badge tone="outline">Your agent</Badge>}
            {!inPanel && <Button variant="ghost" size="sm" aria-controls={notesId} aria-expanded={notesVisible ?? points.length > 0}
              onClick={() => setNotesVisible(value => !(value ?? points.length > 0))}>
              {(notesVisible ?? points.length > 0) ? "Hide notes" : `Show notes${points.length ? ` (${points.length})` : ""}`}
            </Button>}
            {/* Beside the title rather than beneath it (41a): the head bottom-aligns the two so a
                named subject reads as one line instead of a stack that grows. */}
            {row?.entryContext && row.entryContext.kind !== "world" && (
              <div className="fy-chat__about">{aboutLabel(row.entryContext, fold ? world : undefined)}{fold && <ChevronDown size={14} />}</div>
            )}
            {/* The mode changes initiative, never acceptance authority (SPEC-023 R-21). */}
            {loaded && conversationId && worldId && (
              <button
                type="button"
                className="fy-pill"
                style={{ cursor: "pointer", marginLeft: "auto" }}
                title="How eagerly the studio proposes. Nothing lands without your acceptance either way."
                onClick={() => {
                  const next =
                    loaded.initiative === "assist"
                      ? "collaborate"
                      : loaded.initiative === "collaborate"
                        ? "develop"
                        : "assist";
                  setWorldChatInitiative(worldId, conversationId, next);
                }}
              >
                {loaded.initiative === "assist" ? "Assist" : loaded.initiative === "develop" ? "Develop" : "Collaborate"}{fold && <ChevronDown size={14} />}
              </button>
            )}
          </div>

          </>}

          <div className="fy-gate__body">
            {state?.app.builds.filter(build => build.worldId === worldId && (!build.noticeDismissed || build.status === "running" || build.items.some(item => item.state === "running")))
              .map(build => <FoundingProgressCard key={build.worldId} build={build} />)}
            {missing ? (
              <EmptyState
                title="That conversation is not here"
                hint="It may have been deleted. The ones this world still has are in the history beside this."
              />
            ) : conversationId && loaded === null ? (
              <div className="fy-chat__loading">Opening this conversation…</div>
            ) : (
              <ConversationTranscript
                autoRead={readReplies.autoRead}
                workspace={loaded}
                running={running}
                progress={progress}
                failure={failure && !running ? failure : null}
                // Trying again is a turn, and waits out the world's open as a line does (issue 3386).
                canRetry={!wrappingUp && wait === null}
                {...(worldId && conversationId ? { onStop: () => cancelWorldChat(worldId, conversationId) } : {})}
                {...(worldId && conversationId
                  ? { onRetry: (turnId: string) => retryWorldChatTurn(worldId, conversationId, turnId) }
                  : {})}
                {...(worldId ? { onUndoBible: (fromVersion: number) => restoreBible(worldId, fromVersion) } : {})}
              />
            )}
          </div>

          <HeldBar className="fy-chat__composer">
            {(phone || inPanel) && (points.length > 0 || notesFeedback) && <button type="button" className="fy-thread-peek" aria-haspopup="dialog" onClick={() => setUnderstoodOpen(true)}>
              <span><b>{points.length > 0 ? <>What I’ve understood <span>· {carried} of {points.length} ready</span></> : notesFeedback}</b><span>{(notesFeedback && (points.length > 0 ? notesFeedback : "View details"))
                ?? [...groups.map(group => group.subject), ...(openThreads.length ? [`${openThreads.length} still open`] : [])].join(" · ")}</span></span><ChevronUp size={18} />
            </button>}
            {inputs.panel}
            {worldId && conversationId && !agentThread && !running && !starting && !wrappingUp && !voiceActive &&
              !inputs.queueing && !line.sending && wait === null && state?.app.extensions?.status === "ready" &&
              state.app.extensions.packages.some(pack => "enabled" in pack && pack.enabled && pack.skills.length) &&
              typeof window !== "undefined" && window.arke?.extensions && <Suspense fallback={null}>
                <SkillReview key={conversationId + state.app.extensions.revision} catalogue={state.app.extensions}
                  preview={window.arke.extensions} draft={draft.trim()} onSend={reviewedSkill => {
                    const text = draft.trim();
                    if (!text || !checkText(text)) return;
                    const id = sendWorldChat(worldId, conversationId, text, chips.map(c => c.id), undefined, undefined, { reviewedSkill });
                    if (id !== null) line.went(id, draft, conversationId);
                  }} />
              </Suspense>}
            {worldId && conversationId && <VoiceBackgroundActivity worldId={worldId} conversationId={conversationId} operations={loaded?.voiceOperations ?? []} />}
            <Composer
              value={draft}
              focusRequest={composerFocusRequest}
              onChange={setDraft}
              onSubmit={() => {
                const text = draft.trim();
                if (!text || !worldId || wrappingUp || starting || agentThread) return;
                // Kept in the box rather than sent to wait unseen for the world's open (issue 3386).
                if (wait !== null) return;
                if (inputs.queueing) { inputs.sendNext({ text, attachmentIds: chips.map(c => c.id) }, draft); return; }
                if (running) return;
                if (!checkText(text)) return;
                if (!conversationId) {
                  hold({ kind: "say", text });
                  return;
                }
                if (line.sending) return;
                const requestId = sendWorldChat(worldId, conversationId, text, chips.map((c) => c.id));
                // The words leave the box only once the coordinator has taken them (issue 3442).
                if (requestId !== null) line.went(requestId, draft, conversationId);
              }}
              placeholder={conversationId ? "Keep going…" : "Say something about this world…"}
              {...(agentThread ? { lockedTitle: "Your agent writes here" } : {})}
              liveVoiceControl={worldId && conversationId && !agentThread ? <VoiceConversation
                worldId={worldId} conversationId={conversationId} onActive={setVoiceActive} canStart={!running && !starting && !wrappingUp && wait === null}
                available={state?.app.voiceRuntime != null && "backend" in state.app.voiceRuntime && state.app.voiceRuntime.backend === "pipecat"}
                model={state?.app.agents.find(agent => agent.name === "world-builder")?.model ?? "your selected conversation model"} /> : undefined}
              busy={running || starting || voiceActive || line.sending}
              sendNext={inputs.queueing && !starting && !wrappingUp && wait === null && !line.sending}
              queuePaused={inputs.paused}
              busyLabel={starting ? "Starting…" : line.sending ? "Sending…" : "Thinking…"}
              {...(wait !== null ? { waiting: wait } : {})}
              {...(line.notSent !== null ? { notSent: line.notSent } : {})}
              attachments={chips}
              refusals={[...refusals, ...deferredTrouble]}
              // Appended to whatever is already typed, never sent: speaking gets you to a draft,
              // and the draft is still corrected and sent by hand (SPEC-018 R-2, R-5).
              onDictate={voiceActive ? undefined : (text) => setDraft((prev) => (prev ? `${prev} ${text}` : text))}
              readReplies={readReplies.composer}
              // World Chat's model is the chat agent's, chosen in Settings: the coordinator
              // refuses a named model outside a production (issue 1403) and there is no world-level
              // language choice to remember one in, so the chip says which model answers and
              // offers no menu.
              modelControl={state?.app.agents.find(agent => agent.name === "world-builder")?.model ? <ModelChip readOnly state={state} value={state.app.agents.find(agent => agent.name === "world-builder")?.model} set={false} onPick={() => {}} /> : undefined}
              {...(worldId && !wrappingUp
                ? {
                    onAttach: () => {
                      if (conversationId) worldChatAttachFiles(worldId, conversationId);
                      else hold({ kind: "pick" });
                    },
                  }
                : {})}
              {...(worldId && canAttachConversationFiles() && !wrappingUp
                ? {
                    onAttachFiles: (files: readonly File[]) => {
                      if (conversationId) {
                        return attachHostFiles(worldChatAttachTarget(worldId, conversationId), files);
                      }
                      return new Promise<readonly { name: string; reason: string }[]>(resolve => hold({ kind: "files", files }, resolve));
                    },
                    onAttachText: (text: string) => {
                      if (conversationId) {
                        return attachHostText(
                          worldChatAttachTarget(worldId, conversationId),
                          text,
                          "pasted-note.txt",
                        );
                      }
                      return new Promise<readonly { name: string; reason: string }[]>(resolve => hold({ kind: "note", text }, resolve));
                    },
                  }
                : {})}
              onRemoveAttachment={(id) => {
                if (worldId && conversationId) omitAttachment(worldId, conversationId, id, (loaded?.attachments ?? []).map((a) => a.id));
              }}
              {...(worldId && conversationId
                ? {
                    onPromoteAttachment: (attachmentId: string) =>
                      promoteWorldChatAttachment(worldId, conversationId, attachmentId),
                  }
                : {})}
              /*
               * Nothing may be said to a conversation that is being turned into proposals.
               *
               * The window is new: the screen used to leave for the approvals list on the press,
               * so there was no composer left to type into. Now that it waits here, a message or
               * a file landing mid-wrap-up would be appended around `wrapup.completed` — in the
               * conversation but absent from the proposals just made from it, or written after it
               * closed. The coordinator does not refuse it, so the screen must not offer it.
               */
              disabledReason={
                wrappingUp
                  ? "This conversation is being turned into proposals."
                  : (composerReason(state) ?? closedReason(loaded?.status))
              }
            />
            {/* Stop lives on the working line in the transcript now, beside what it would stop. */}
          </HeldBar>
        </div>

        {!phone && <div id={notesId} className="fy-gate__side" hidden={!(notesVisible ?? points.length > 0)}>
          <div className="fy-panel__head">
            <div className="fy-panel__headline">
              <div className="fy-panel__title">What I&rsquo;ve understood</div>
              <div className="fy-panel__count">
                {carried} of {points.length} ready
              </div>
            </div>
            {mediaRefusal && <div className="fy-panel__mediawhy" role="status">{mediaRefusal}</div>}
          </div>

          {understoodBody}
          <div className="fy-chat__accept">{acceptAll}{decisionNotices}</div>
        </div>}
        <PageSheet className="fy-understood-sheet" open={(phone || inPanel) && understoodOpen} title="What I’ve understood" onClose={() => {
          setUnderstoodOpen(false);
          // Dismissing the last result removes the opener. Return to the existing draft instead.
          if (points.length === 0 && !notesFeedback) setComposerFocusRequest(value => value + 1);
        }} footer={<div className="fy-chat__acceptrow"><span>Writes {carried} to the world</span>{acceptAll}</div>}>
          <div className="fy-panel__count">{carried} of {points.length} ready</div>
          {mediaRefusal && <div className="fy-panel__mediawhy" role="status">{mediaRefusal}</div>}
          {understoodBody}{decisionNotices}
        </PageSheet>
      </div>
      {rowMenu}
    </div>
  );
}

/**
 * Where each card on an agent thread was decided in the client, and how fast (SPEC-067 R-20,
 * R-28). Data lines only: a card decided in Arke has none, and one answered faster than a person
 * reads a card carries the warning dot, so a client answering its own questions is seen here.
 */
export function AgentDecisionLines({ decisions, actions }: {
  decisions: NonNullable<WorldChatLoaded["agentDecisions"]>; actions: WorldChatLoaded["actions"];
}) {
  const title = (id: string) => actions.find(action => action.actionId === id)?.shown.title ?? "A card";
  const surface = { "client-form": "", "client-panel": " panel", "client-page": " page" } as const;
  return <div className="fy-agent-decisions" aria-label="Decided in your agent">
    {[...decisions].reverse().slice(0, 10).map(row => <div key={row.actionId} className={cx("fy-agent-decisions__line", row.fast && "is-fast")}
      title={row.fast ? "Answered in under 300 ms" : undefined}>
      <span className={cx("fy-set__dot", row.fast && "fy-set__dot--warn")} aria-hidden="true" />
      {/* A grant's approval was nobody's answer just now (R-25): it names the grant and has no speed,
          and the person's own setting by name (R-25b), so a card it approved never reads as one they gave a grant for. */}
      <span>{row.surface === "session-grant" ? `${title(row.actionId)} · approved by ${row.grantKind !== undefined && isAgentSettingGrantKind(row.grantKind) ? "your setting" : "grant"} · ${row.client.name}`
        : `${title(row.actionId)} · ${row.decision === "approve" ? "approved" : "denied"} in ${row.client.name}${surface[row.surface]} · ${row.answeredInMs < 1_000 ? `${row.answeredInMs} ms` : `${(row.answeredInMs / 1_000).toFixed(1)} s`}`}</span>
    </div>)}
  </div>;
}

/**
 * The kinds a grant can cover (contracts' `agentGrantEligible`), as the owner reads them, and the
 * two grants a standing approval gives, and the person's setting, which are named for what they
 * cover rather than for a kind (SPEC-067 R-25a, R-25b).
 */
const GRANT_KIND_LABEL: Record<string, string> = {
  "world-chat-bible-edit": "Bible edits", "world-chat-scene-edit": "scene edits", "rename-world": "world renames",
  "world-chat-production-create": "new productions", "world-chat-production-metadata": "production details",
  "world-chat-production-scene": "scene changes", "world-chat-production-scene-command": "scene commands",
  "world-chat-sheet": "sheets", "world-chat-canon": "Canon entries", "world-chat-world-metadata": "world details", "world-chat-art-direction": "art direction",
  "world-chat-voice-assignment": "voice assignments", "world-chat-artifact-metadata": "artifact details", "world-chat-artifact-reference": "artifact references",
  "world-chat-reference-result-use": "reference choices", "world-chat-production-episode": "episodes", "world-chat-production-season": "seasons",
  "world-chat-production-overview": "story overviews", "world-chat-production-model": "production models", "world-chat-production-style": "production styles",
  "world-chat-production-episode-order": "episode order", "world-chat-production-scene-order": "scene order", "world-chat-production-take-review": "take reviews",
  "world-chat-production-take-file": "filed takes", "world-chat-production-timeline-operation": "cut changes",
  "agent-file-inbox": "inbox files", "agent-use-filed-picture": "filed pictures as references",
  [agentStandingGrantKind("changes")]: "changes to this world", [agentStandingGrantKind("free-generation")]: "generation with no charge",
  [agentSettingGrantKind("changes")]: "changes to this world", [agentSettingGrantKind("free-generation")]: "generation with no charge",
  [agentSettingGrantKind("everything")]: "every card",
};

/**
 * "Approve all like this", while it lasts (SPEC-067 R-25): what the agent's cards are being
 * approved for and until when, with the owner's End. Only grants alive now are sent here, so a
 * line is never a grant that ended with a restart. Without `onEnd` (a browser, a phone) the line
 * is data alone.
 *
 * The person's setting (R-25b) has a line of its own: no time, since it lasts until they turn it
 * off, and no End, since ending the line alone would leave the setting on and the next card would
 * open it again. It is turned off where it was turned on, in Settings › Your agents.
 */
export function AgentGrantLines({ grants, onEnd }: { grants: NonNullable<WorldChatLoaded["agentGrants"]>; onEnd?: (grantId: string) => void }) {
  // A standing approval's grant lasts its day; "Approve all like this" its eight hours (R-25a).
  const until = (grant: { grantedAt: string; actionKind: string }) => {
    const at = new Date(Date.parse(grant.grantedAt) + (grant.actionKind.startsWith("agent-standing:") ? AGENT_STANDING_MS : AGENT_GRANT_MS));
    return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
  };
  return <div className="fy-agent-decisions" aria-label="Approving for your agent">
    {grants.map(grant => {
      const bySetting = isAgentSettingGrantKind(grant.actionKind);
      return <div key={grant.grantId} className="fy-agent-decisions__line">
        <span className="fy-set__dot" aria-hidden="true" />
        <span>{`Approving ${GRANT_KIND_LABEL[grant.actionKind] ?? grant.actionKind.replace(/^world-chat-/, "").replaceAll("-", " ")} · ${bySetting ? "by your setting" : `until ${until(grant)}`}`}</span>
        {onEnd && !bySetting && <Button size="sm" onClick={() => onEnd(grant.grantId)}>End</Button>}
      </div>;
    })}
  </div>;
}

function aboutLabel(context: NonNullable<WorldChatSummary["entryContext"]>, world?: WorldBundle): string {
  switch (context.kind) {
    case "canon-entry":
      return `about ${context.entryId}`;
    case "canon-question":
      return "about a canon question";
    case "sheet":
      return `about ${world?.sheets.find(sheet => sheet.id === context.sheetId)?.name ?? context.sheetId}`;
    case "attachment":
      return "about an attachment";
    case "bench":
      return "Bench conversation";
    case "production":
      return `Development · ${context.productionId}`;
    case "episode":
      return `episode · ${context.episodeId}`;
    case "scene":
      return `scene · ${context.sceneId}`;
    case "shot":
    case "stage":
    case "takes":
      return `${context.kind} · ${context.shotId}`;
    case "generate":
      return `Generate · ${context.shotId ?? context.sceneId ?? context.productionId}`;
    case "cut":
      return `Cut · ${context.productionId}`;
    default:
      return "";
  }
}

/** Points group under the thing they are about, per R-15 — not under what kind of change they are. */
function groupBySubject<P extends { id: string; kind: string; subject: string; subjectKey?: string; subjectKind: string }>(
  points: readonly P[],
): Array<{ key: string; subject: string; kind: string; items: P[] }> {
  const groups: Array<{ key: string; subject: string; kind: string; items: P[] }> = [];
  for (const point of points) {
    if (point.kind === "question") continue;
    // By what the thing is, not what it is called: two scenes can share a title (issue 3093).
    const key = point.subjectKey ?? point.subject;
    const existing = groups.find((g) => g.key === key);
    if (existing) existing.items.push(point);
    else groups.push({ key, subject: point.subject, kind: point.subjectKind, items: [point] });
  }
  return groups;
}

/**
 * What a failed turn says.
 *
 * Plainly, and about the app rather than the person: they typed something reasonable and waited.
 * The `detail` the coordinator carries is operator-safe by construction, so it can be shown, but
 * it is a supporting clause and never the whole sentence -- "the studio took too long to answer"
 * on its own does not tell somebody the message is still there and can be sent again.
 */
/**
 * Why the composer cannot send, when it cannot (§2.8).
 *
 * A dead box that says nothing is the failure this avoids: without a harness there is no one to
 * answer, and the honest thing is to say so rather than accept a message that will go nowhere.
 */
function composerReason(state: ReturnType<typeof useStore>["state"]): string | undefined {
  if (!state) return "Still connecting.";
  if (state.app.health.harness.status !== "healthy") {
    return "Chat needs the harness running. Everything already understood is still here.";
  }
  return undefined;
}

/**
 * Why the composer cannot send — and after Accept all, it can.
 *
 * A closed conversation used to refuse with "send one back to carry on", which is advice nobody
 * could take: Accept all writes what it carried, so a wrap-up that succeeded leaves no proposal
 * to send back and the thread was finished whether or not the person was. Saying something
 * reopens it, which is what carrying on has always meant.
 *
 * Archived still refuses. That one was filed on purpose and is restored on purpose.
 */
function closedReason(status: string | undefined): string | undefined {
  if (status === "archived") return "This conversation is archived. Restore it to carry on.";
  return undefined;
}
