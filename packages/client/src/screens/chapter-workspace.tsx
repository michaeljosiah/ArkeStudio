import { ChapterReviewControl } from "../components/chapter-review.js";
import { QuoteReview } from "../components/quote-review.js";
import { ManuscriptReviewPassage } from "../components/manuscript-review.js";
import { parkedDrafts, parkedKey, type ParkedDraft } from "../lib/chapter-drafts.js";
import { AudioStudioWorkspace } from "./audio-studio-workspace.js";
import { AudioStudioPassagePanel } from "./audio-studio-passage-panel.js";
import { Composer } from "../components/composer.js";
import { HeldBar } from "../components/held-bar.js";
import { PageSheet } from "../components/page-sheet.js";
import { AudiobookExportSheet } from "../components/audiobook-export.js";
import { ResponsiveSheet } from "../components/responsive-sheet.js";
import { SceneBackRow } from "./scene-workspace/responsive-chrome.js";
import { Fragment, useId, useLayoutEffect, useEffect, useMemo, useRef, useState, useCallback, useSyncExternalStore } from "react";
import { Link, useParams, useNavigate, useSearchParams } from "react-router";
import {
  chapterCalled,
  chapterParagraphs,
  countWords,
  chapterManuscriptWords,
  paragraphSpans,
  changedSpan,
  passageOf,
  passageDiff,
  composePassage,
  type PassageSegment,
  targetWords,
  type ChangedSpan,
  type ChapterContinuity,
  type ChapterSummary,
  type ChapterVoices,
  type BlockTimingInput,
  type ChapterAudiobook,
  narratorLabelFor,
  audiobookSpeakerColours,
  pinTarget,
  performanceNote,
  pinnedLines,
  unassignedQuotes,
  castStanding,
  reconcileCast,
  legacyVoiceModel,
  voicedBlocks,
  type ProductionBundle,
  type ProseReadSource,
  type StagedProposal,
  type WorldChatSubject,
  type WorldBundle,
  overviewMoved,
  PASSAGE_KEPT_MAX,
  PASSAGE_SPAN_MAX,
  readerPlace,
  audiobookReadingNotes,
  chapterNarratorChoice,
  voiceDisplayLabel,
  mainPhotoFor,
  CHAPTER_PLAN_LIMITS,
  chapterGoal,
  storyProgressDay,
  pendingSheets,
  defaultShortName,
  designatedVoiceSample,
  shortNameOf,
  pictureKeyParts,
  pictureWords,
  sentenceHashes,
  formatRunningTime,
  type ChapterReview,
} from "@arke-studio/contracts";
import { ProductionConversation, StagedDecision, type DockAsk } from "../components/conversation.js";
import { RichMarkdownEditor } from "../components/editor/rich-markdown-editor.js";
import { updateRichModeGate, type RichModeGate } from "../components/editor/rich-mode.js";
import { Chat, ChevronDown, ChevronLeft, ChevronRight, FileText, FocusCorners, PagesSide, Pin, Play, RotateCcw, Sparkle, Speaker, X } from "../components/icons.js";
import { COARSE_QUERY, useCompact, useMediaQuery, usePhone } from "../lib/media-query.js";
import { ARKE_HALF_QUERY, useHoldArkeHalf } from "../lib/arke-half.js";
import { marginsRemembered, namesRemembered, rememberDock, rememberedDocks, rememberMargins, rememberNames, type ChapterMargins } from "../lib/chapter-dock.js";
import { chapterView, rememberChapterView } from "../lib/chapter-view.js";
import { useGlobalChat } from "../components/global-chat-context.js";
import { BriefFields, DocHead, FindBar, FormatBar, GoalField, GoalRing, NEW_CHARACTER, PageHeldBar, WritingBar } from "./chapter-room.js";
import type { FindState } from "../components/editor/writing-aids.js";
import type { MarginItem } from "../components/editor/margins.js";
import { ConnectedProposalPanel } from "../domain/connected.js";
import { renderInlineMarkdown } from "../components/inline-markdown.js";
import { CompareVersions } from "./chapter-compare.js";
import { ReviewNotes } from "./chapter-review-notes.js";
import { ChapterTellNote, manuscriptTellMarks } from "./chapter-tell-notes.js";
import { applyKeptRewrites, markedInsertion, matchesRewriteBody, RewriteResult, rewriteBusy, rewriteEvidenceLabel, rewriteForProposal } from "./chapter-tell-rewrite.js";
import { TELL_KINDS, tellPassageRanges, type TellKind } from "@arke-studio/contracts";
import { manuscriptPassageViews, manuscriptTellStrip } from "../lib/chapter-passage-checks.js";
import { placeReviewNotes, quoteText, type PlacedNote, type ReviewFinding } from "../lib/review-notes.js";
import { acceptChapterReviewUpdate } from "../lib/chapter-review.js";
import { PassageReports } from "./selection-reports.js";
import { ChapterInspectors } from "./chapter-inspectors.js";
import { ChapterWriters } from "./writing-bridge.js";
import { ChapterWorkflows } from "./listening-workflow.js";
import { ChapterReports, type ChapterWatch } from "./chapter-reports.js";
import { ArkePrompt, passageRefusal, SelectionBar, type BarAt } from "./chapter-ask.js";
import type { SlashCommand } from "../components/editor/slash-commands.js";
import type { Editor } from "@tiptap/core";
import { BookStrip, CastCards, ChapterOverview, ProgressSteps, type CastCard, type ProgressStep } from "./chapter-overview.js";
import { NameCard, type NameCardSheet } from "./chapter-names.js";
import type { LinkedName } from "../components/editor/linked-names.js";
import type { Mention } from "../components/editor/mentions.js";
import type { ChapterView } from "../lib/chapter-dock.js";
import { PageReadControl, useProsePageRead, type PageRead, type PageReadBlock } from "../components/page-read.js";
import { EmptyState, Screen } from "../components/layout.js";
import { Button, cx } from "../components/ui.js";
import { continuityStamp } from "../lib/continuity.js";
import { passageAction, passageActions, type PassageAction } from "../lib/passage-actions.js";
import { useProduction } from "../lib/selectors.js";
import { SceneTitle } from "../components/fields.js";
import { EditableText } from "../components/fields.js";
import { ListenButton, listenLeads } from "../components/audiobook-player.js";
import { BlockPicturePanel, pictureStart, useChapterPictures } from "../components/audiobook-picture.js";
import { IllustrationSheet, IllustrationStatus, useIllustration, useIllustrationSheet } from "../components/audiobook-illustrate.js";
import { LookSheet } from "../components/audiobook-look.js";
import { NewLookSheet } from "../components/audiobook-new-look.js";
import {
  AudiobookBlocks, AudiobookFilterMenu, AudiobookSide, BlockPanel, BlocksPress, useBlockSeamActs,
  DirectSheet, DirectionCard, NotesPress, ReadSheet, ReadSheetActions, PerformedSpeaker,
  ReadingMenu, SpeakerLinesDialog, blockPanelHead, blockTakes, paragraphsToCast,
  useChapterAudiobook, type AudiobookIntent, type BlockRow, type PanelTab, type SpeakerChoices,
  type SpeakerPick,
} from "./chapter-audiobook.js";
import { MenuPress, ToolMenu, type ToolMenuItem } from "../components/menu.js";
import { NarratorDialog } from "./audiobook-narrator.js";
import { BlockTimingPanel, betweenClocks, timingLanes } from "./chapter-timing.js";
import { BedPanel, ReactionsPanel } from "../components/audiobook-beds.js";
import { playClip } from "../lib/audio.js";
import { mediaUrl } from "../lib/media.js";
import {
  openChapter,
  setAudiobookReading,
  setAudiobookTiming,
  setAudiobookReaction,
  setAudiobookBed,
  setAudiobookSound,
  readChapterVersion,
  restoreChapter,
  subscribeChapterReview,
  requestChapterReview,
  recheckChapterPassage,
  rewriteChapterPassage,
  decideChapterReview,
  saveChapter,
  subscribeChapterOpenResults,
  subscribeChapterSaveResults,
  type ChapterOpenResult,
  type ChapterSaveResult,
  useStoreSelector, shallowEqual,
  editChapterPlan,
  deriveContinuity,
  stopContinuity,
  useDeriving,
  castVoices,
  setAudiobookRecorded,
  setVoicePin,
  requestVoiceCatalogue,
  stopVoices,
  useCasting,
  useAudiobookRuns,
  useAudiobookRecords,
  acceptProposal,
  discardProposal,
  onWorldChange,
  subscribeWorldChatSendResults,
  updateProposalPassage,
  useGateNotices,
  gateAnswered,
  forgetGateRequest,
  moveAudiobookPicture,
} from "../lib/store.js";

/**
 * The chapter, opened (design turn 126, issue 874): a manuscript you can read, type into and
 * hear, beside what it draws on and the thread that drafts it.
 *
 * The scene workspace's sibling, and drawn on its shell: the rail folded to marks, the
 * manuscript in the centre, Arke docked on the right. What is different is what the centre holds.
 * A chapter is prose with an order (SPEC-012 §2.1), so the centre is an editor at a reading
 * measure and nothing here mentions shots, takes or dispatch.
 *
 * Three things this screen holds by rule rather than by habit:
 *
 * - The body is fetched on open and never carried on the summary. `ChapterSummary` is body-free
 *   so the bundle is not the book; `open-chapter` answers with the body, its version and the hash
 *   of the bytes read, and the editor holds those three until the record moves.
 * - Typing saves after a pause, preserving the original non-empty v1 on its first edit (SPEC-012 R-5).
 *   The save names the base it read, so a save over a file that moved is refused, not merged.
 * - Arke's drafts arrive as the staged card in the thread (issue 714). While one waits the
 *   editor locks and the draft stands in the prose's place; Accept and Discard live on the card.
 */

/** Long enough that a pause reads as a pause, short enough that nobody watches the word "Saving". */
const AUTOSAVE_MS = 1200;

/** What an empty chapter says. */
/*
 * What the prose calls a character: the full name, and the short name — the written one, or the
 * default when it is a real name rather than an article or a title, which would otherwise mark
 * every sentence that starts with one.
 */
const NOT_A_NAME = new Set(["the", "a", "an", "old", "young", "mr", "mrs", "ms", "dr", "sir", "lady", "lord", "miss", "mister", "captain", "king", "queen"]);
function proseNames(sheet: { name: string; shortName?: string }): string[] {
  const written = sheet.shortName?.trim();
  if (written !== undefined && written !== "" && written !== sheet.name) return [sheet.name, written];
  const short = defaultShortName(sheet.name);
  // In any case: `the Queen` defaults to `the`, which would otherwise be linked everywhere.
  return short === sheet.name || NOT_A_NAME.has(short.replace(/\.$/, "").toLowerCase()) ? [sheet.name] : [sheet.name, short];
}

const MOD = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
/** The room's shortcuts, as ⋯ lists them (D-7). */
const SHORTCUTS: readonly [string, string][] = [
  ["Focus", `${MOD}Shift+F`],
  ["Leave Focus", "Esc"],
  ["Find", `${MOD}F`],
  ["Insert a name", "@"],
  ["Blocks", "/"],
  ["Continue", `${MOD}Enter`],
];

// A placeholder labels; it does not explain (turn 137, SPEC-056 R-53).
const PLACEHOLDER = "Start writing";
/** Draws on's Add, started in the thread for the author to finish (design turn 192). */
const DRAWS_ON_LINE = "This chapter draws on ";

type OpenedRecord = {
  body: string;
  /** A successful outline replacement, retained until the authoritative summary is refreshed. */
  drafted?: boolean;
  version: number;
  hash: string;
  versions: number[];
  rewriteVersions?: number[];
  /** The continuity record beside the chapter (turn 129), read with it; "unreadable" when one is there but cannot be read. */
  continuity: ChapterContinuity | "unreadable" | null;
  /** The cast of lines beside the chapter (turn 130), the same way. */
  voices: ChapterVoices | "unreadable" | null;
  /** The audiobook record beside the chapter (turn 146, SPEC-047 R-1), the same way. */
  audiobook: ChapterAudiobook | "unreadable" | null;
  /** The takes that record names that are gone from the shelf, as the coordinator found them at open (codex on PR 1183). */
  audiobookMissing: readonly string[];
};

/** A suggested question: asked for its answer, so nothing is staged from it (issue 1295). */
function question(label: string): { label: string; replyOnly: true } {
  return { label, replyOnly: true };
}

/**
 * A save that must follow one still in flight after the screen is gone (codex, PR 879): the
 * answer to the first names the base the second needs, so the second waits for it here, outside
 * any component. A refusal keeps the text for the next screen to recover.
 */
function flushAfter(
  pending: string,
  save: { worldId: string; prodId: string; file: string; value: string; baseHash: string; landedBody: string | null },
): void {
  // Parked first, sent later: the reply this waits for never comes if the transport drops, and
  // a reconnect brings a snapshot rather than the event. The next screen to open the chapter
  // takes the parked text up and settles it against what is on disk (codex, PR 879).
  const key = parkedKey(save.worldId, save.prodId, save.file);
  const waiting: ParkedDraft = { value: save.value, baseHash: save.baseHash, landedBody: save.landedBody };
  parkedDrafts.get(key)?.cancel?.();
  parkedDrafts.set(key, waiting);
  const unsubscribe = subscribeChapterSaveResults((result) => {
    if (result.requestId !== pending) return;
    unsubscribe();
    if (parkedDrafts.get(key) !== waiting) return;
    if (result.disposition !== "saved" || result.hash === undefined) {
      const held = parkedDrafts.get(key);
      if (held?.value === save.value) held.conflict = true;
      return;
    }
    const held = { value: save.value, baseHash: result.hash, landedBody: null };
    parkedDrafts.set(key, held);
    keepUntilSaved(key, held, saveChapter(save.worldId, save.prodId, save.file, save.value, result.hash));
  });
  waiting.cancel = unsubscribe;
}

/**
 * Drafts a screen could not save before it was gone: disconnected or still awaiting a result.
 * Kept here, outside any component,
 * by chapter file, and taken up by the next screen to open that chapter, which sends them against
 * the base they were written on if the record has not moved since — or against the text an
 * older save of the same screen carried, `landedBody`, if that is what is on disk — and says so
 * if the record has genuinely moved.
 */
// Shared with Publish, which waits for these editor-owned saves before capturing the manuscript.

/**
 * Asks from the passage menu, by chapter, until the dock is done with them (codex on PR 1232).
 * Outside any component for the same reason as the drafts above: the screen is keyed by chapter
 * and goes when the author moves to another, and an ask waiting, sent or not taken is still
 * theirs when they come back.
 */
const heldAsks = new Map<string, DockAsk>();
/*
 * The last rewrite asked of a passage on each chapter (SPEC-056 R-25): what Another version asks
 * again. Held outside the screen like the asks, so it outlives a remount while its revision waits.
 */
const lastRewrites = new Map<string, { line: string; subject: WorldChatSubject }>();

/** How long after a keystroke a Continue waits for the editor to hand its words on. */
const CONTINUE_SETTLE_MS = 600;

/** How many versions of one edit can be asked for (D-6). */
const MAX_VERSIONS = 3;

/*
 * What the page asked that a staged revision answers (SPEC-056 R-25, R-26). The page notes, when it
 * sends an ask, that the next passage revision to arrive on the chapter is that ask's answer, and
 * tags it on arrival: a version of the revision it was asked of, or the first of its own. Versions
 * are then exactly what the author asked to be versions, never two unrelated edits that happen to
 * touch the same words (codex on PR 1807). Held outside the screen, so leaving the chapter keeps them.
 */
export type AskKind = "rewrite" | "continue" | "describe" | "dialogue";
export type AskTag = { ask: AskKind; root: string };
const askTags = new Map<string, AskTag>();
/**
 * `turn` is the thread's turn the ask became, once it was taken: followed to its end, so a turn
 * that ends without a revision lets the page stop waiting and shows where the answer went instead
 * (issue 1827). Before it, a reply-only answer left the page silent, or "Asking…" up for good.
 */
const awaitedAsks = new Map<string, { ask: AskKind; root: string | null; known: readonly string[]; press: string; turn?: { conversationId: string; turnId: string } }>();
/** A version kept and not yet landed, with the ones to let go when it does. */
const chosenVersions = new Map<string, { kept: string; others: readonly string[] }>();

function passageRevisions(proposals: readonly StagedProposal[], path: string): StagedProposal[] {
  return [...proposals]
    .filter((entry) => entry.proposal.kind === "chapter-draft" && entry.proposal.origin?.gesture === "passage-revision" && entry.proposal.targets.some((t) => t.path === path))
    .sort((left, right) => left.proposal.created.localeCompare(right.proposal.created) || left.proposal.id.localeCompare(right.proposal.id));
}

/**
 * The versions of the newest passage revision on the chapter (R-25): it and every revision tagged
 * as a version of the same one, oldest first. An untagged revision is a version of nothing.
 */
export function passageVersions(proposals: readonly StagedProposal[], path: string, tags: ReadonlyMap<string, AskTag> = askTags): string[] {
  const revisions = passageRevisions(proposals, path);
  const newest = revisions.at(-1);
  if (newest === undefined) return [];
  const root = tags.get(newest.proposal.id)?.root ?? newest.proposal.id;
  return revisions.filter((entry) => entry.proposal.id === root || tags.get(entry.proposal.id)?.root === root).map((entry) => entry.proposal.id);
}

/** Test hook: the asks a page awaits, by chapter, and the tags it gave. */
export function __tagAskForTest(id: string, tag: AskTag): void {
  askTags.set(id, tag);
}
/**
 * A partial accept on its way, by chapter, for the same reason (codex on PR 1232): the keep lands
 * after the screen may have gone, and the accept it promised is sent by the next one to see it.
 */
type HeldKeep = {
  id: string;
  revision: number;
  expected: string;
  rejoins: number;
  /** The consequences confirmed with the press, carried to the accept the keep promised. */
  confirm?: string;
  /** The keep itself, to send again under its own id after a rejoin that may have lost it. */
  request: { requestId: string; path: string; span: { before: string; after: string }; kept: number[] };
};
const heldKeeps = new Map<string, HeldKeep>();
/**
 * An accept on its way, by chapter: its decision holds the others until it settles. It keeps
 * what it sent, to send again under its own id after a rejoin that may have lost it.
 */
type HeldAccept = { id: string; rejoins: number; requestId: string; revision: number; confirm?: string };
const heldAccepts = new Map<string, HeldAccept>();
// Only for the world's session they were pressed in (codex on PR 1232): closed and opened again,
// an ask still waiting would otherwise go by itself, quoting prose that may have moved since.
onWorldChange(() => {
  heldAsks.clear();
  heldKeeps.clear();
  heldAccepts.clear();
  // Keyed by the chapter's path alone, so a copied world would inherit them (codex on PR 1807).
  lastRewrites.clear();
  askTags.clear();
  awaitedAsks.clear();
  chosenVersions.clear();
});
// The answer to a held ask is kept with it (codex on PR 1232): the store remembers only recent
// answers, and a chapter left for long enough would come back to one it no longer has.
subscribeWorldChatSendResults((result) => {
  for (const [key, held] of heldAsks) {
    if (held.sent?.requestId !== result.requestId) continue;
    // With what refused it (issue 3442), which the dock says after "Not sent".
    heldAsks.set(key, { ...held, answered: result.admitted, ...(!result.admitted && result.detail !== undefined ? { why: result.detail } : {}) });
    // A quiet ask's turn is followed to its end (issue 1827). Recorded here, not by the screen, so
    // an answer that comes while the author is in another chapter is not lost (codex on PR 1830).
    if (held.quiet !== true || !result.admitted || result.turnId === undefined) continue;
    for (const [path, awaited] of awaitedAsks) {
      if (awaited.press === held.press) awaitedAsks.set(path, { ...awaited, turn: { conversationId: held.sent.conversationId, turnId: result.turnId } });
    }
  }
});
/** Test hook: asks and parked drafts outlive a screen by design, so each test starts with none. */
export function __clearHeldAsksForTest(): void {
  heldAsks.clear();
  parkedDrafts.clear();
  heldKeeps.clear();
  heldAccepts.clear();
  lastRewrites.clear();
  askTags.clear();
  awaitedAsks.clear();
  chosenVersions.clear();
}

/** Sending is not saving: an answer can refuse after the editor has unmounted. */
function keepUntilSaved(key: string, held: ParkedDraft, requestId: string | null): void {
  if (requestId === null) return;
  const unsubscribe = subscribeChapterSaveResults((result) => {
    if (result.requestId !== requestId) return;
    unsubscribe();
    if (parkedDrafts.get(key) !== held) return;
    if (result.disposition === "saved") parkedDrafts.delete(key);
    else held.conflict = true;
  });
  held.cancel = unsubscribe;
}

/** What the Looks item says (design turn 194d): how many of the chapter's characters have a look chosen. */
function lookState(record: ChapterAudiobook | "unreadable" | null): string {
  const chosen = record === null || record === "unreadable" ? 0 : Object.values(record.look?.characters ?? {}).filter((who) => who.lookId !== undefined).length;
  return chosen > 0 ? `${chosen} chosen` : "";
}

/** The most paragraphs one page read carries — the frame's own cap, so a longer chapter reads its first thousand. */
const PAGE_READ_BLOCK_CAP = 1000;

/**
 * The dock's first prompt follows the plan (turn 127): a chapter with a synopsis and no prose is
 * drafted from the synopsis; a chapter with prose is continued. A pure decision, so it is one.
 */
export function firstPrompt(live: string, synopsis: string | undefined): string {
  return live.trim() === "" && synopsis !== undefined && synopsis.trim() !== "" ? "Draft from the synopsis" : "Draft the rest";
}

const noSubscribe = () => () => {};

export function ChapterScreen() {
  const { worldId, prodId, chapterId } = useParams();
  const { world, production } = useProduction(worldId, prodId);
  const navigate = useNavigate();
  const chapter = production?.chapters.find((c) => c.id === chapterId || c.file === chapterId);
  // The bundle is here and does not hold it: a bookmark to a chapter since deleted, or a typo.
  // Said, with the way back, rather than left on "Opening…" for a body that will never come.
  if (world && production && !chapter) {
    return (
      <Screen id="chapter">
        <EmptyState
          title="No such chapter"
          action={
            <Button onClick={() => navigate(`/w/${encodeURIComponent(world.meta.worldId)}/p/${encodeURIComponent(production.meta.id)}/story/chapters`)}>
              Chapters
            </Button>
          }
        />
      </Screen>
    );
  }
  if (world && production && chapter) {
    return (
      <ChapterWorkspace
        key={`${world.meta.worldId}/${production.meta.id}/${chapter.id}`}
        world={world}
        production={production}
        chapter={chapter}
      />
    );
  }
  return (
    <Screen id="chapter">
      <EmptyState title="Opening chapter…" />
    </Screen>
  );
}

/** Where the chapter's file lives, world-relative — the path a staged draft names as its target. */
function chapterPath(production: ProductionBundle, chapter: ChapterSummary): string {
  return `productions/${production.meta.id}/chapters/${chapter.file}.md`;
}

/**
 * The draft waiting on this chapter, if one is (the scene workspace's rule for a staged scene).
 *
 * Newest first, because two drafts can target one file and the one the thread is showing is the
 * later one. The review projection carries the prose (`chapter-review.test.ts`), which is what
 * lets the page draw the draft without a second read path.
 */
export function stagedChapterDraft(
  proposals: readonly StagedProposal[],
  path: string,
  /** One proposal by id, whether or not it is the newest (codex on PR 1232). */
  id?: string,
): { staged: StagedProposal; body: string | null; before: string | null } | undefined {
  const staged = [...proposals]
    .filter((entry) => entry.proposal.kind === "chapter-draft" && entry.proposal.targets.some((t) => t.path === path))
    .filter((entry) => id === undefined || entry.proposal.id === id)
    .sort((left, right) =>
      left.proposal.created.localeCompare(right.proposal.created) || left.proposal.id.localeCompare(right.proposal.id),
    )
    .at(-1);
  if (!staged) return undefined;
  const prose = staged.review?.targets.find((t) => t.path === path)?.fields.find((f) => f.field === "Prose");
  // Both sides, so the passage a revision changed is drawn from the two rather than carried twice
  // (turn 128).
  return { staged, body: prose?.proposed ?? null, before: prose?.before ?? null };
}

/** The most a selection may hold to be asked about (turn 128). */
const PASSAGE_MAX = 1_200;

/**
 * The selection as a subject, or null when it is not one (turn 128): three words or more, at
 * most 1,200 characters, and inside one paragraph — that is where the coordinator will look for
 * it, so a selection across a blank line could never be found. Under, over or across, nothing is
 * offered, and the reason is not on the screen.
 */
export function passageSubject(text: string | null): string | null {
  const trimmed = text?.trim() ?? "";
  if (trimmed === "" || countWords(trimmed) < 3 || trimmed.length > PASSAGE_MAX) return null;
  if (/\r?\n[ \t]*\r?\n/.test(trimmed)) return null;
  return trimmed;
}

/**
 * The paragraph a selection starts in, counted from one by blank lines as the coordinator counts
 * them (turn 128), or null when the text has no such paragraph. What anchors the ask: the
 * coordinator looks for the passage there and only there.
 */
export function paragraphAt(text: string, offset: number): number | null {
  const index = paragraphSpans(text).findIndex((span) => offset >= span.start && offset <= span.end);
  return index < 0 ? null : index + 1;
}

const TIGHTEN = passageAction("tighten")!;
const ASK_ELSE = passageAction("other")!;
const NONE_REFUSED: ReadonlySet<number> = new Set();
const HOLD_TO_STYLE = passageAction("style")!;

/** The widest the Ask Arke menu draws, its border and padding included (chapter-room.css). */
const ASK_MENU_WIDTH = 320;

/**
 * Where the press beside a selection goes: at the end of the selected words, in the manuscript's
 * own coordinates. Off screen (no DOM selection to measure, as under test) it sits at the top.
 */
type AskAt = { top: number; left: number; end: boolean };
const ASK_UNPLACED: AskAt = { top: 0, left: 0, end: false };

/** The press beside words ending at (`right`, `bottom`) on screen, in the host's coordinates. */
function askBeside(host: HTMLElement, right: number, bottom: number): AskAt {
  const frame = host.getBoundingClientRect();
  const at = right - frame.left + 8;
  return {
    top: Math.max(0, bottom - frame.top - 22),
    left: Math.max(0, Math.min(at, frame.width - 150)),
    // The menu is wider than the press (codex on PR 1232): near the right edge it opens leftward
    // from the press's end rather than over the dock.
    end: at > frame.width - ASK_MENU_WIDTH,
  };
}

function askAt(host: HTMLElement | null): AskAt {
  const selection = typeof window.getSelection === "function" ? window.getSelection() : null;
  if (!host || !selection || selection.rangeCount === 0) return ASK_UNPLACED;
  const rect = selection.getRangeAt(0).getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return ASK_UNPLACED;
  return askBeside(host, rect.right, rect.bottom);
}

/** The selection bar's width as drawn (chapter-room.css), for centring it over the selection. */
const BAR_WIDTH = 260;

/** The bar above the selected words, centred on them, and the menu's top under them (R-22, R-23). */
function barAt(host: HTMLElement | null, fallback: AskAt): BarAt {
  const selection = typeof window.getSelection === "function" ? window.getSelection() : null;
  if (!host || !selection || selection.rangeCount === 0) return barFromAnchor(fallback);
  const rect = selection.getRangeAt(0).getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return barFromAnchor(fallback);
  const frame = host.getBoundingClientRect();
  const left = Math.max(0, Math.min(rect.left + rect.width / 2 - frame.left - BAR_WIDTH / 2, frame.width - BAR_WIDTH));
  // The tones open beside the menu: 228px more, so they take their own side (codex on PR 1804).
  return { top: Math.max(0, rect.top - frame.top - 46), left, below: rect.bottom - frame.top + 8, end: left > frame.width - 320, subEnd: left > frame.width - 560 };
}

/**
 * The same from the source's anchor, where only the selection's end can be measured: the bar sits
 * where the press did, in the gutter beside the selection's line (issue 1238), and the menu opens under it.
 */
function barFromAnchor(at: AskAt): BarAt {
  return { top: at.top, left: at.left, below: at.top + 46, end: at.end };
}

/** What lays text out in a textarea, copied to the mirror that measures where a selection ends. */
const MIRRORED = [
  "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "fontFamily", "fontSize", "fontStyle", "fontVariant", "fontWeight", "letterSpacing", "lineHeight",
  "textIndent", "textTransform", "tabSize", "wordSpacing",
] as const;

/**
 * The same for the Markdown source (codex on PR 1232): a textarea's selection is not the
 * document's, so `getSelection` measures nothing there, or something stale elsewhere. Where its
 * selection ends is found by laying the text before it out again in a hidden copy of the box.
 */
function askAtSource(host: HTMLElement | null, area: HTMLTextAreaElement): AskAt {
  if (!host || typeof window.getComputedStyle !== "function") return ASK_UNPLACED;
  const box = area.getBoundingClientRect();
  if (box.width === 0 && box.height === 0) return ASK_UNPLACED;
  const style = window.getComputedStyle(area);
  const mirror = document.createElement("div");
  for (const key of MIRRORED) mirror.style[key] = style[key];
  // As wide as the text the box actually wraps (codex on PR 1232): its client width, padding in
  // and border and scrollbar out. The CSS width would include a scrollbar the mirror lacks, and
  // lines would break elsewhere. The border is added back when the offsets are placed.
  Object.assign(mirror.style, {
    position: "absolute", top: "0", left: "-9999px", visibility: "hidden", whiteSpace: "pre-wrap", overflowWrap: "break-word",
    height: "auto", boxSizing: "border-box", border: "0",
    ...(area.clientWidth > 0 ? { width: `${area.clientWidth}px` } : {}),
  });
  mirror.textContent = area.value.slice(0, area.selectionEnd);
  const mark = document.createElement("span");
  mark.textContent = "\u200b";
  mirror.appendChild(mark);
  document.body.appendChild(mirror);
  // A layout-less DOM (the tests') measures nothing; the offsets then count as the box's corner.
  const [offsetTop, offsetHeight] = [mark.offsetTop || 0, mark.offsetHeight || 0];
  mirror.remove();
  const border = (side: string) => parseFloat(side) || 0;
  return askBeside(
    host,
    // Keep the line's height, but put the press in the source's reserved right gutter. The
    // selection can end mid-line, where anchoring at its last word would cover the next ones.
    box.right,
    box.top + border(style.borderTopWidth) + offsetTop + offsetHeight - (area.scrollTop || 0),
  );
}

export function ChapterWorkspace({
  world,
  production,
  chapter,
}: {
  world: WorldBundle;
  production: ProductionBundle;
  chapter: ChapterSummary;
}) {
  const worldId = world.meta.worldId;
  const navigate = useNavigate();
  const prodId = production.meta.id;
  const path = chapterPath(production, chapter);
  const { connection, rejoins } = useStoreSelector(store => ({ connection: store.connection, rejoins: store.rejoins }), shallowEqual);

  /*
   * What was read, and the request that read it.
   *
   * Re-asked when the summary's version or file hash moves, including same-version plan edits,
   * and after a refusal. An unchanged saved body lets local typing continue on the new base;
   * competing prose keeps the draft for an explicit choice. Our saves return their own hash.
   */
  const [record, setRecord] = useState<OpenedRecord | null>(null);
  const reportWatch: ChapterWatch = useRef(null);
  const [review, setReview] = useState<ChapterReview | null>(null);
  const [rewriteSubmission, setRewriteSubmission] = useState<{ id: string; requestId: string } | null>(null);
  const rewriteRequest = useRef<{ id: string; requestId: string } | null>(null);
  /**
   * The continuity record a derivation finished with (turn 129), held rather than read back off
   * the store each render: a rerun that fails replaces the store's last word, and the last
   * record must still stand. A fresh open replaces it (codex on PR 907): what the disk holds now
   * is the record, whether that is a newer one, none, or one that cannot be read.
   */
  const [finishedRecord, setFinishedRecord] = useState<ChapterContinuity | null>(null);
  /** The cast a run finished with (turn 130), held for the same reason; a fresh open replaces it. */
  const [finishedCast, setFinishedCast] = useState<ChapterVoices | null>(null);
  /** The audiobook record a run finished with (turn 146), the same way. */
  const [finishedAudiobook, setFinishedAudiobook] = useState<ChapterAudiobook | null>(null);
  const [openFailure, setOpenFailure] = useState<string | null>(null);
  const [reopen, setReopen] = useState(0);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveRefusal, setSaveRefusal] = useState<string | null>(null);
  const [readNow, setReadNow] = useState(false);
  const [voicedNow, setVoicedNow] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The save in flight, by requestId; a newer draft waits in `queuedDraft` until it answers. */
  const pendingSave = useRef<string | null>(null);
  const queuedDraft = useRef<string | null>(null);
  /**
   * A draft the transport could not carry, and the base it was written against; sent on the next
   * open against the record just read. Begins as whatever the last screen on this chapter parked.
   */
  const parked = parkedDrafts.get(parkedKey(worldId, prodId, chapter.file));
  const [draftConflict, setDraftConflict] = useState(parked?.conflict ?? false);
  const conflictRef = useRef(draftConflict);
  conflictRef.current = draftConflict;
  const unsentDraft = useRef<string | null>(parked?.value ?? null);
  const unsentBase = useRef<string | null>(parked?.baseHash ?? null);
  /** The text an older save of the screen that parked this carried; on disk, it is not a move. */
  const unsentLanded = useRef<string | null>(parked?.landedBody ?? null);
  /** The text the pending save carried, so the answer can become the record without a re-read. */
  const savedText = useRef<string | null>(null);
  /** A read asked for while a save was pending; begun once the save lands (turn 126's fourth rule). */
  const readAfterSave = useRef(false);
  /** A derivation asked for while a save was pending; sent once the save lands (turn 129, SPEC-012 R-41). */
  const deriveAfterSave = useRef(false);
  /** A cast asked for while a save was pending, the same way (turn 130); `changed` for the edited paragraphs alone (turn 198). */
  const castAfterSave = useRef<false | { scope?: "changed" }>(false);
  /** A voiced read asked for while a save was pending (turn 130): begun once the save lands. */
  const voicedAfterSave = useRef(false);
  /** An audiobook read, or a direction, asked for while a save was pending (turn 146): sent once the save lands, so the takes are of the words on disk. */
  const audiobookAfterSave = useRef<AudiobookIntent | null>(null);
  /** The hook's own sender for that intent, held for the save handler, which outlives the render that made it. */
  const audiobookResume = useRef<(intent: AudiobookIntent) => void>(() => {});
  /*
   * The latest record and draft, for callbacks that outlive the render that made them: the
   * autosave timer, the save answer and the unmount flush all need the base hash as it is now,
   * not as it was when they were created — a queued callback holding an older hash is a save
   * refused for a base this editor itself moved (codex, PR 879).
   */
  const recordRef = useRef<OpenedRecord | null>(null);
  recordRef.current = record;
  const draftRef = useRef<string | null>(null);
  draftRef.current = draft;
  /*
   * Which editor's words count. Adopting a record from disk replaces the editor's document, and
   * the editor being replaced can flush its last serialisation on the way out; a change carrying
   * an older epoch is that flush, and is dropped rather than written over the adopted text.
   */
  const epoch = useRef(0);

  useEffect(() => {
    // Nothing leaves the client while the transport is down; the connection coming back is a
    // dependency so a chapter opened during an outage does not sit on "Opening…" for good.
    parkedDrafts.get(parkedKey(worldId, prodId, chapter.file))?.cancel?.();
    if (connection !== "open") return;
    // Taken up above, at mount; the next screen must not take it up again after this one sends it.
    parkedDrafts.delete(parkedKey(worldId, prodId, chapter.file));
    const requestId = openChapter(worldId, prodId, chapter.id);
    if (requestId === null) return;
    return subscribeChapterOpenResults((result: ChapterOpenResult) => {
      if (result.requestId !== requestId) return;
      // The save result owns the next base while a write is in flight. A refusal asks again.
      if (pendingSave.current !== null) return;
      if (result.disposition === "opened" && result.body !== undefined && result.version !== undefined && result.hash !== undefined) {
        const opened: OpenedRecord = {
          body: result.body,
          version: result.version,
          hash: result.hash,
          versions: result.versions ?? [],
          ...(result.rewriteVersions ? { rewriteVersions: result.rewriteVersions } : {}),
          continuity: result.continuityUnreadable === true ? "unreadable" : (result.continuity ?? null),
          voices: result.voicesUnreadable === true ? "unreadable" : (result.voices ?? null),
          audiobook: result.audiobookUnreadable === true ? "unreadable" : (result.audiobook ?? null),
          audiobookMissing: result.audiobookMissing ?? [],
        };
        const previous = recordRef.current;
        recordRef.current = opened;
        setRecord(opened);
        setFinishedRecord(null);
        setFinishedCast(null);
        setFinishedAudiobook(null);
        setOpenFailure(null);
        // A plan edit can change the file hash without changing its prose. Keep the local
        // words and adopt that base only when the saved prose is still the body we read.
        const unsent = unsentDraft.current ?? (draftRef.current !== previous?.body ? draftRef.current : null);
        const unsentAgainst = unsentBase.current ?? previous?.hash ?? null;
        const landed = unsentLanded.current;
        unsentDraft.current = null;
        unsentBase.current = null;
        unsentLanded.current = null;
        // Our own save landing just before the transport dropped is not a move: the body read is
        // the text that save carried, and the newer text goes out against its hash. The same for
        // the save a previous screen on this chapter had in flight when it parked the text.
        const ours =
          (savedText.current !== null && opened.body === savedText.current) ||
          (landed !== null && opened.body === landed);
        if (unsent !== null && !conflictRef.current &&
            (unsentAgainst === opened.hash || ours || (previous !== null && previous.body === opened.body))) {
          if (opened.body !== unsent) {
            draftRef.current = unsent;
            setDraft(unsent);
            setSaving(true);
            setSaveRefusal(null);
            flushSave(unsent);
            return;
          }
        } else if (unsent !== null) {
          if (timer.current !== null) clearTimeout(timer.current);
          timer.current = null;
          queuedDraft.current = null;
          draftRef.current = unsent;
          setDraft(unsent);
          conflictRef.current = true;
          setDraftConflict(true);
          setSaving(false);
          setSaveRefusal("the chapter changed · your draft is kept");
          return;
        }
        // Adopting cancels what the record being replaced still had going: a timer holding
        // pre-adoption text would fire, read the adopted hash, and write the old words over the
        // restored or accepted ones without cutting a version; a save in flight is answered for
        // a record this screen no longer shows (codex, PR 879).
        if (timer.current !== null) {
          clearTimeout(timer.current);
          timer.current = null;
        }
        queuedDraft.current = null;
        pendingSave.current = null;
        epoch.current += 1;
        setSaving(false);
        // Someone else's edit is adopted, ours has already been saved: either way the text on
        // disk is the text (the Bible's three-writer rule).
        setDraft(null);
      } else {
        setOpenFailure(result.reason ?? "The chapter could not be opened.");
      }
    });
  }, [worldId, prodId, chapter.id, chapter.version, chapter.hash, reopen, connection]);

  const live = record?.body ?? "";
  const text = draft ?? live;

  const flushSave = useCallback(
    (value: string) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      const current = recordRef.current;
      if (current === null) return;
      if (conflictRef.current) {
        setSaving(false);
        setSaveRefusal("the chapter changed · your draft is kept");
        return;
      }
      // One save at a time: a second sent before the first answers would name a base the first
      // is about to move, and be refused for it. The newer text waits for the answer instead.
      if (pendingSave.current !== null) {
        queuedDraft.current = value;
        return;
      }
      savedText.current = value;
      const requestId = saveChapter(worldId, prodId, chapter.file, value, current.hash);
      if (requestId === null) {
        // Nothing left the client. Said so, and kept for the reconnect, rather than reported
        // saved because the timer fired.
        unsentDraft.current = value;
        unsentBase.current = current.hash;
        setSaving(false);
        setSaveRefusal("offline · kept to send");
        return;
      }
      pendingSave.current = requestId;
    },
    [worldId, prodId, chapter.file],
  );

  useEffect(() => {
    // Hiding does not unmount the chapter. Send the pending prose before background timers slow.
    const hidden = () => {
      if (document.visibilityState === "hidden" && timer.current !== null && draftRef.current !== null) flushSave(draftRef.current);
    };
    document.addEventListener("visibilitychange", hidden);
    return () => document.removeEventListener("visibilitychange", hidden);
  }, [flushSave]);

  useEffect(() => {
    return subscribeChapterSaveResults((result: ChapterSaveResult) => {
      if (result.requestId !== pendingSave.current) return;
      reportWatch.current?.accept(result, pendingSave.current);
      pendingSave.current = null;
      if (result.disposition === "saved" && result.version !== undefined && result.hash !== undefined) {
        const savedBody = savedText.current;
        const previous = recordRef.current;
        const saved = {
          body: savedBody ?? recordRef.current?.body ?? "",
          drafted: recordRef.current?.drafted === true || (chapter.status === "outlined" && savedBody !== null &&
            savedBody.trim() !== "" && savedBody.trim() !== recordRef.current?.body.trim()),
          version: result.version,
          hash: result.hash,
          versions: previous && result.version > previous.version ? [...previous.versions, previous.version] : previous?.versions ?? [],
          ...(previous?.rewriteVersions ? { rewriteVersions: previous.rewriteVersions } : {}),
          // The record beside the chapter is untouched by a save; the summary's hash moving past
          // it is what makes it stale (turn 129).
          continuity: recordRef.current?.continuity ?? null,
          voices: recordRef.current?.voices ?? null,
          audiobook: recordRef.current?.audiobook ?? null,
          audiobookMissing: recordRef.current?.audiobookMissing ?? [],
        };
        recordRef.current = saved;
        setRecord(saved);
        setSaveRefusal(null);
        // Typed since the save left: the newer text goes out now, against the base just returned.
        if (queuedDraft.current !== null) {
          const next = queuedDraft.current;
          queuedDraft.current = null;
          flushSave(next);
          return;
        }
        setSaving(false);
        // Dropped only when the editor still holds exactly what was saved; a keystroke since
        // then is a newer draft and stays.
        setDraft((current) => (current === savedBody ? null : current));
        if (readAfterSave.current) {
          readAfterSave.current = false;
          setReadNow(true);
        }
        // The press waited for the words to land, so the run reads what landed and never pays
        // for a record against words the screen had already left behind.
        if (deriveAfterSave.current) {
          deriveAfterSave.current = false;
          deriveContinuity(worldId, prodId, chapter.file);
        }
        if (castAfterSave.current !== false) {
          const { scope } = castAfterSave.current;
          castAfterSave.current = false;
          castVoices(worldId, prodId, chapter.file, scope);
        }
        if (voicedAfterSave.current) {
          voicedAfterSave.current = false;
          setVoicedNow(true);
        }
        if (audiobookAfterSave.current !== null) {
          // Back through the hook, not straight to the store (codex on PR 1186): the hook keeps
          // the intent's blocks for every answer to a price or a consent that follows.
          const intent = audiobookAfterSave.current;
          audiobookAfterSave.current = null;
          audiobookResume.current(intent);
        }
      } else {
        // Keep the latest words, including typing after the refused request. Read the new
        // base to distinguish a plan-only change from competing prose, never merge blindly.
        unsentDraft.current = draftRef.current ?? queuedDraft.current ?? savedText.current;
        unsentBase.current = recordRef.current?.hash ?? null;
        if (timer.current !== null) clearTimeout(timer.current);
        timer.current = null;
        setSaving(false);
        queuedDraft.current = null;
        readAfterSave.current = false;
        deriveAfterSave.current = false;
        castAfterSave.current = false;
        voicedAfterSave.current = false;
        audiobookAfterSave.current = null;
        setSaveRefusal("save refused · your draft is kept");
        setReopen((n) => n + 1);
      }
    });
  }, [flushSave, chapter.status]);

  /*
   * A save in flight when the transport drops never answers: the connection coming back brings
   * a snapshot, not the result. Its newest text is kept as unsent, so the reopen above sends it
   * against a fresh base, and the foot says so rather than staying on "Saving…" (codex, PR 879).
   */
  useEffect(() => {
    if (connection === "open") return;
    // The newest text not yet on disk: what is being typed inside the pause, else what waits
    // behind the save in flight, else what that save carried. The pause itself is cancelled —
    // its timer would find no transport — and the reopen on reconnect sends the text instead
    // of adopting the disk over it (codex, PR 879).
    const typing = timer.current !== null ? draftRef.current : null;
    const value = typing ?? queuedDraft.current ?? (pendingSave.current !== null ? savedText.current : null);
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    pendingSave.current = null;
    queuedDraft.current = null;
    if (value === null || value === recordRef.current?.body) return;
    unsentDraft.current = value;
    unsentBase.current = recordRef.current?.hash ?? null;
    setSaving(false);
    setSaveRefusal("offline · kept to send");
  }, [connection]);

  /*
   * Leaving flushes what has not gone out rather than cancelling it: the screen promises the
   * chapter saves as you type, and the sentence before a rail press is the one most easily
   * lost. The newest text is the draft; if it is the text of a save already in flight there is
   * nothing to do, if a save is in flight with older text the flush waits behind it for the
   * base that save returns (`flushAfter`), and otherwise it goes now against the base the
   * editor holds. Park the words until the answer proves they saved, even after this listener
   * is gone; the next screen can recover a refusal (issue 954).
   */
  useEffect(
    () => () => {
      if (timer.current !== null) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      const current = recordRef.current;
      // The newest text: what is being typed, else what was already waiting for a transport.
      const value = draftRef.current ?? unsentDraft.current;
      const base = draftRef.current !== null ? (current?.hash ?? unsentBase.current) : unsentBase.current;
      if (value === null || base === null) return;
      if (current !== null && value === current.body && unsentDraft.current === null) return;
      const key = parkedKey(worldId, prodId, chapter.file);
      const held: ParkedDraft = { value, baseHash: base, landedBody: savedText.current, conflict: conflictRef.current };
      parkedDrafts.get(key)?.cancel?.();
      parkedDrafts.set(key, held);
      if (conflictRef.current) return;
      if (pendingSave.current !== null) {
        if (savedText.current !== value) {
          flushAfter(pendingSave.current, {
            worldId,
            prodId,
            file: chapter.file,
            value,
            baseHash: base,
            landedBody: savedText.current,
          });
        } else keepUntilSaved(key, held, pendingSave.current);
        return;
      }
      // A transport that is down here would lose the words with the screen; they are parked for
      // the next one to open this chapter (codex, PR 879).
      const sent = saveChapter(worldId, prodId, chapter.file, value, base);
      keepUntilSaved(key, held, sent);
    },
    [worldId, prodId, chapter.file],
  );

  const onChangeAt = (at: number) => (value: string) => {
    // A change from an editor already replaced by an adoption is its parting flush, not typing.
    if (at !== epoch.current) return;
    richWrite.current = richMode ? value : null;
    draftRef.current = value;
    setDraft(value);
    if (conflictRef.current) return;
    setSaving(true);
    setSaveRefusal(null);
    if (timer.current) clearTimeout(timer.current);
    // The rich editor can hand over its final serialisation during the same hide event.
    if (document.visibilityState === "hidden") flushSave(value);
    else timer.current = setTimeout(() => flushSave(value), AUTOSAVE_MS);
  };
  const onChange = onChangeAt(epoch.current);

  /* Which editor owns this chapter: the Bible's gate, for the Bible's reasons. */
  const [preferSource, setPreferSource] = useState(false);
  const richWrite = useRef<string | null>(null);
  const gate = useRef<RichModeGate | null>(null);
  if (!preferSource) gate.current = updateRichModeGate(gate.current, text, richWrite.current);
  const richRefusal = gate.current?.verdict ?? null;
  const richMode = richRefusal === null && !preferSource;

  /*
   * The draft waiting on this chapter, if one is; the editor locks while it waits. Of a passage's
   * versions (R-25) the one shown is the author's to choose, the newest until they step back.
   */
  // A revision the page awaits is tagged when it arrives, and the versions read again.
  const [tagged, setTagged] = useState(0);
  useEffect(() => {
    const awaited = awaitedAsks.get(path);
    if (awaited === undefined) return;
    const arrived = passageRevisions(world.proposals, path).find((entry) => entry.proposal.source !== "Arke rewrite" && !awaited.known.includes(entry.proposal.id) && !askTags.has(entry.proposal.id));
    if (arrived === undefined) return;
    askTags.set(arrived.proposal.id, { ask: awaited.ask, root: awaited.root ?? arrived.proposal.id });
    awaitedAsks.delete(path);
    setTagged((count) => count + 1);
  }, [world.proposals, path]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ordinaryVersions = useMemo(() => passageVersions(world.proposals, path), [world.proposals, path, tagged]);
  const [shownVersion, setShownVersion] = useState<string | null>(null);
  // Any newer draft, a version or not, is the one to see (codex on PR 1807).
  const newestDraft = stagedChapterDraft(world.proposals, path)?.staged.proposal.id ?? null;
  const newestRewrite = rewriteForProposal(review, newestDraft);
  const versions = newestRewrite ? newestRewrite.attempts.flatMap(attempt =>
    attempt.baseHash === newestRewrite.attempt.baseHash && attempt.proposalId && world.proposals.some(item => item.proposal.id === attempt.proposalId)
      ? [attempt.proposalId] : []) : ordinaryVersions;
  useEffect(() => setShownVersion(null), [newestDraft]);
  const shown = shownVersion !== null && versions.includes(shownVersion) ? shownVersion : undefined;
  const candidateDraft = stagedChapterDraft(world.proposals, path, shown);
  const draftBaseVersion = candidateDraft?.staged.proposal.targets.find(target => target.path === path)?.baseVersion;
  const earlierDraft = record !== null && draftBaseVersion != null && draftBaseVersion < record.version;
  const [reviewingEarlier, setReviewingEarlier] = useState<string | null>(null);
  const earlierKey = `${candidateDraft?.staged.proposal.id}:${record?.version}`;
  // Accepting a replacement must not put an older alternative over the accepted manuscript.
  // Keep the proposal available for deliberate review or discard, without deleting alternatives.
  const stagedDraft = earlierDraft && reviewingEarlier !== earlierKey ? undefined : candidateDraft;
  const heldRewrite = rewriteForProposal(review, stagedDraft?.staged.proposal.id ?? null);
  const busyRewrite = Object.values(review?.passageRewrites ?? {}).flat().find(rewriteBusy);
  const rewriteAttempt = heldRewrite?.attempt;
  const proposedBody = stagedDraft?.body ?? null;
  const scoredBody = useMemo(() => !!rewriteAttempt && matchesRewriteBody(rewriteAttempt, proposedBody), [rewriteAttempt, proposedBody]);
  const locked = stagedDraft !== undefined || record === null;

  /*
   * Read the chapter: a page read, one block per paragraph, of the saved record (issue 859).
   *
   * The blocks are declared from the text on screen and resolved against the file, so the
   * press waits out a pending save before it asks — otherwise the voice and the page would
   * disagree about what the chapter says.
   */
  const paragraphs = useMemo(() => chapterParagraphs(live), [live]);
  const blocks: (PageReadBlock & { source: ProseReadSource })[] = paragraphs.slice(0, PAGE_READ_BLOCK_CAP).map((body, i) => ({
    heading: `${i + 1} of ${paragraphs.length}`,
    body,
    source: { of: "chapter", productionId: prodId, chapterId: chapter.id, paragraph: i },
  }));
  const pageRead = useProsePageRead({ pageId: chapter.id, title: chapter.title, blocks });
  useEffect(() => {
    if (!readNow) return;
    setReadNow(false);
    pageRead.begin();
  }, [readNow, pageRead]);

  /*
   * The voiced read (turn 130, SPEC-012 R-46): the same page read, its blocks the chapter's
   * paragraphs split at the cast lines by the one rule both ends use, narration in the
   * narrator's voice and a line in its speaker's. The frame names the chapter once and the
   * coordinator expands it, so a cast of four hundred lines never overflows the frame; the
   * blocks here label and count. A stale cast still reads what it still finds.
   */
  const castingState = useCasting()[`${worldId}/${prodId}/${chapter.id}`];
  useEffect(() => {
    if (castingState?.state === "cast" && castingState.record !== undefined) setFinishedCast(castingState.record);
  }, [castingState]);
  const voices = useMemo((): ChapterVoices | "unreadable" | null => {
    const opened = record?.voices ?? null;
    if (finishedCast === null) return opened;
    if (opened === null || opened === "unreadable" || finishedCast.derivedAt >= opened.derivedAt) return finishedCast;
    return opened;
  }, [record?.voices, finishedCast]);
  const castingNow = castingState?.state === "casting";
  const voicesRecord = voices === "unreadable" ? null : voices;
  // Where the cast stands against the saved words (design turn 198): current, stale in the
  // paragraphs an edit touched, or — a cast from before paragraph hashes — stale whole (`moved`).
  const castStand = useMemo(
    () => (voicesRecord === null ? null : castStanding(voicesRecord, record?.body ?? live, chapter.bodyHash)),
    [voicesRecord, record?.body, live, chapter.bodyHash],
  );
  const voicesStale = castStand !== null && !castStand.current;
  const voicesMoved = voicesStale && castStand.legacy;
  const toCastCount = castStand?.toCast.length ?? 0;
  const voiced = useMemo(() => voicedBlocks(live, voicesRecord), [live, voicesRecord]);
  const sheetNameOf = (id: string) => world.sheets.find((sheet) => sheet.id === id)?.name ?? id;
  const voicedRead = useProsePageRead({
    pageId: `${chapter.id}#voiced`,
    title: chapter.title,
    blocks: voiced.blocks.map((block) => ({
      heading: block.speaker === undefined ? "Narration" : block.sheet !== undefined ? sheetNameOf(block.sheet) : block.speaker,
      body: block.text,
      source: { of: "chapter-voiced", productionId: prodId, chapterId: chapter.id },
    })),
    sources: [{ of: "chapter-voiced", productionId: prodId, chapterId: chapter.id }],
    voiceOf: (index) => {
      const block = voiced.blocks[index];
      return block?.speaker === undefined ? "narrator" : block.sheet !== undefined ? sheetNameOf(block.sheet) : block.speaker;
    },
  });
  useEffect(() => {
    if (!voicedNow) return;
    setVoicedNow(false);
    voicedRead.begin();
  }, [voicedNow, voicedRead]);
  // A recast landing while a voiced read plays would remap the band, the count and the speaker
  // labels onto audio made from the earlier cast (codex on PR 914, round two): the read stops
  // with the cast it was made from, and the next press reads the new one.
  // When it was cast is part of the key (codex on PR 924): a recast that reads the same prose
  // and finds the same number of lines can still name different speakers.
  const castKey = voicesRecord === null ? null : `${voicesRecord.hash}:${voicesRecord.derivedAt}:${voicesRecord.lines.length}`;
  const readCast = useRef<string | null>(null);
  useEffect(() => {
    if (!voicedRead.reading) {
      readCast.current = castKey;
      return;
    }
    if (readCast.current !== castKey) voicedRead.stop();
  }, [castKey, voicedRead]);
  const castNote =
    castingState?.state === "unavailable" || castingState?.state === "failed"
      ? `could not cast · ${castingState.reason ?? "the run failed"}`
      : castingState?.state === "stopped"
        ? "stopped · the last cast stands"
        : null;
  // `changed` casts only the paragraphs edited since the cast (design turn 198, rule 13).
  const castLinesPress = (scope?: "changed") => {
    if (castingNow || locked) return;
    if ((draft !== null && draft !== live) || pendingSave.current !== null) {
      castAfterSave.current = scope !== undefined ? { scope } : {};
      if (draft !== null && draft !== live) flushSave(draft);
      return;
    }
    castVoices(worldId, prodId, chapter.file, scope);
  };
  /** Who speaks, by lines, the narration first: the Voices panel's rows. */
  // The lines as read, the author's pins applied (SPEC-012 R-64): what the panel counts is what is voiced.
  // Held to the prose first (design turn 198): a moved paragraph keeps its lines, a kept line counts.
  const castLinesRead = useMemo(() => {
    if (voicesRecord === null) return [];
    const standing = reconcileCast(voicesRecord, live);
    return pinnedLines(standing.lines, standing.pins, live).lines;
  }, [voicesRecord, live]);
  const speakers = useMemo(() => {
    const counts = new Map<string, { speaker: string; sheet?: string; lines: number }>();
    for (const line of castLinesRead) {
      const key = line.sheet ?? line.speaker;
      const held = counts.get(key);
      if (held !== undefined) held.lines += 1;
      else counts.set(key, { speaker: line.speaker, ...(line.sheet !== undefined ? { sheet: line.sheet } : {}), lines: 1 });
    }
    return [...counts.values()].sort((a, b) => b.lines - a.lines || a.speaker.localeCompare(b.speaker));
  }, [castLinesRead]);
  const narrationBlocks = voiced.blocks.filter((block) => block.speaker === undefined).length;
  // The Voices dot is the Audiobook view's speaker colour (SPEC-047 R-33), one a speaker across the book.
  const speakerColours = useMemo(
    () => audiobookSpeakerColours(production?.chapters ?? [], speakers.flatMap((who) => (who.sheet !== undefined ? [who.sheet] : []))),
    [production?.chapters, speakers],
  );
  const narratorName = narratorLabelFor(useStoreSelector(store => store.state?.app.narrator) ?? null, world.meta.worldId);
  // The catalogue says whether an assigned voice can speak now (turn 130's rule, codex on PR
  // 914): asked for once a cast is shown, and a voice it lacks or marks reads in the
  // narrator's, said so in the row rather than found out when the block fails.
  const catalogue = useStoreSelector(store => store.voiceCatalogue);
  const castShown = voicesRecord !== null;
  useEffect(() => {
    if (castShown && connection === "open") requestVoiceCatalogue(worldId);
  }, [castShown, connection, worldId]);
  const voiceUnavailable = (voice: { provider: string; model?: string; voiceId: string }): boolean => {
    if (catalogue === null) return false;
    const model = voice.model ?? legacyVoiceModel(voice.provider, voice.voiceId, world.clonedVoices ?? []);
    const listed = catalogue.find(
      (candidate) => candidate.provider === voice.provider && candidate.voiceId === voice.voiceId && (model === null || candidate.model === model),
    );
    return listed === undefined || listed.unavailableReason !== undefined;
  };
  // A read under way when a draft arrives is stopped with it: the manuscript now shows the
  // draft, and the accepted prose must not go on sounding under it (codex, PR 879).
  const drafted = stagedDraft !== undefined;
  useEffect(() => {
    if (drafted && pageRead.reading) pageRead.stop();
    if (drafted && voicedRead.reading) voicedRead.stop();
  }, [drafted, pageRead.reading, pageRead.stop, voicedRead.reading, voicedRead.stop]);
  const readVoiced = {
    ...voicedRead,
    begin: () => {
      if ((draft !== null && draft !== live) || pendingSave.current !== null) {
        voicedAfterSave.current = true;
        if (draft !== null && draft !== live) flushSave(draft);
        return;
      }
      voicedRead.begin();
    },
    // The shipped narrator's read (design turn 182) waits for the save too; a second press reads.
    beginShipped: () => {
      if ((draft !== null && draft !== live) || pendingSave.current !== null) {
        if (draft !== null && draft !== live) flushSave(draft);
        return;
      }
      voicedRead.beginShipped();
    },
  };
  // The block being read, for the band over the manuscript (turn 130).
  const voicedAt = voicedRead.reading && voicedRead.at !== null ? voiced.blocks[voicedRead.at] ?? null : null;
  /*
   * The Audiobook view (turn 146, SPEC-047 R-30): the same room, the prose as blocks with a
   * state each. Carried in the address so a row on the door opens straight into it and a test
   * can mount it; the manuscript's editor stays mounted underneath, hidden, so its autosave
   * and its draft are exactly where they were when the view goes back.
   */
  const [searchParams, setSearchParams] = useSearchParams();
  // Timing (design turn 187) is the third view, in the address the same way.
  const viewParam = searchParams.get("view");
  const view = chapterView(worldId, prodId, chapter.id, viewParam);
  useEffect(() => { rememberChapterView(worldId, prodId, chapter.id, view); }, [worldId, prodId, chapter.id, view]);
  // Remembered views and old Timing links need the same editor chrome as direct Studio links.
  useEffect(() => {
    if (view !== "timing" || viewParam === "audio-studio") return;
    setSearchParams(params => { const next = new URLSearchParams(params); next.set("view", "audio-studio"); return next; }, { replace: true });
  }, [view, viewParam, setSearchParams]);
  const chooseView = (next: ChapterView) => {
    rememberChapterView(worldId, prodId, chapter.id, next);
    setSearchParams(
      (params) => {
        const copy = new URLSearchParams(params);
        if (next !== "manuscript") copy.set("view", next === "timing" ? "audio-studio" : next);
        else copy.delete("view");
        return copy;
      },
      { replace: true },
    );
  };
  // The record a run finished with stands until a fresh open replaces it, as the cast's does:
  // the run's last word arrives on its finished event, and what the disk holds now is read
  // again only when the chapter is.
  const audiobookRun = useAudiobookRuns()[`${worldId}/${prodId}/${chapter.id}`];
  useEffect(() => {
    if (audiobookRun?.record !== undefined) setFinishedAudiobook(audiobookRun.record);
  }, [audiobookRun?.record]);
  // A write outside a run — a block's direction set, a card accepted (turn 146) — answers with
  // the record too, and is taken the same way: the newest record stands, whoever wrote it.
  const writtenAudiobook = useAudiobookRecords()[`${worldId}/${prodId}/${chapter.id}`];
  useEffect(() => {
    if (writtenAudiobook?.record !== undefined) setFinishedAudiobook((held) => (held === null || writtenAudiobook.record!.updatedAt >= held.updatedAt ? writtenAudiobook.record! : held));
  }, [writtenAudiobook]);
  // The takes the coordinator found gone belong to the record it was answering with: a run's
  // record, taken when newer, has made them again, so the list goes with the opened record alone.
  const audiobookRecord = useMemo((): { record: ChapterAudiobook | "unreadable" | null; missing: readonly string[] } => {
    const opened = record?.audiobook ?? null;
    const missing = record?.audiobookMissing ?? [];
    if (finishedAudiobook === null) return { record: opened, missing };
    if (opened === null || opened === "unreadable" || finishedAudiobook.updatedAt >= opened.updatedAt) return { record: finishedAudiobook, missing: [] };
    return { record: opened, missing };
  }, [record?.audiobook, record?.audiobookMissing, finishedAudiobook]);
  // Below 700 the Audiobook view is one column and a block's panel is a sheet (turn 165l).
  const phone = usePhone();
  const compact = useCompact();
  // On a Fold7 an open dock is the hinge half beside the chapter, not a drawer over it (turn 202).
  const half = useMediaQuery(ARKE_HALF_QUERY);
  const coarse = useMediaQuery(COARSE_QUERY);
  const [notesOpen, setNotesOpen] = useState(false);
  // Brief (SPEC-056 R-10): docked open by default at 2000 and wider, a press away below that.
  const briefWide = useMediaQuery("(min-width: 2000px)");
  const [briefChoice, setBriefChoice] = useState<boolean | null>(null);
  const brief = briefChoice ?? briefWide;
  const [synopsisOpen, setSynopsisOpen] = useState(false);
  const [blockSheet, setBlockSheet] = useState(compact);
  // The toolbar's compact form follows the room it has, not the window (design turn 203, issue
  // 1642): 194's one line is drawn while it fits the centre and folds once it would not. At 1200
  // with Arke open the centre was 823 and the line 1,164, so it ran past the column and the column
  // scrolled sideways. Folded, it comes back once the line has the room it last measured.
  const [narrowToolbar, setNarrowToolbar] = useState(compact);
  const viewLine = useRef<HTMLDivElement>(null);
  const lineWidth = useRef<number | null>(null);
  const [readingOpen, setReadingOpen] = useState(false);
  const closeReadingMenu = () => {
    setReadingOpen(false);
    requestAnimationFrame(() => viewLine.current?.querySelector<HTMLElement>('[data-testid="direct-illustrate"]')?.focus({ preventScroll: true }));
  };
  const [blockSelection, setBlockSelection] = useState<import("./chapter-audiobook.js").BlockSelection | null>(null);
  const chapterCentre = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = chapterCentre.current;
    if (!node) return;
    const measure = () => setBlockSheet(compact || node.clientWidth > 0 && node.clientWidth < 900);
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(node);
    return () => observer?.disconnect();
  }, [compact]);
  useLayoutEffect(() => {
    const line = viewLine.current;
    if (!line) return;
    const fit = () => {
      if (compact) {
        setNarrowToolbar(true);
        return;
      }
      const room = line.clientWidth;
      if (!(room > 0)) return;
      const full = line.scrollWidth;
      setNarrowToolbar((narrow) => {
        // Folded with no width measured (it was a tablet's a moment ago): unfold once to measure.
        if (narrow) return lineWidth.current !== null && room < lineWidth.current;
        if (!(full > room + 1)) return false;
        lineWidth.current = full;
        return true;
      });
    };
    fit();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    observer?.observe(line);
    // The line fills after the chapter opens — the record's presses, the price, a count — without
    // its box changing size, which is all a ResizeObserver hears: measured only on opening, the
    // line at 1200 with Arke open ran to 1,269 in 823 and stayed unfolded (installed 0.5.74).
    const filled = typeof MutationObserver === "undefined" ? null : new MutationObserver(fit);
    filled?.observe(line, { childList: true, subtree: true, characterData: true });
    return () => {
      observer?.disconnect();
      filled?.disconnect();
    };
  }, [compact, view, narrowToolbar]);
  useLayoutEffect(() => {
    const centre = chapterCentre.current, line = viewLine.current;
    if (!compact || view !== "audiobook" || !centre || !line) return;
    const back = centre.querySelector<HTMLElement>(".fy-scene-back");
    const scroller = centre.closest<HTMLElement>('[data-screen="chapter"]') ?? centre;
    const measure = () => {
      const top = back?.getBoundingClientRect().height ?? 0;
      scroller.style.setProperty("--chapter-action-top", top + "px");
      scroller.style.setProperty("--chapter-action-space", top + line.getBoundingClientRect().height + "px");
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(line); if (back) observer?.observe(back);
    return () => { observer?.disconnect(); scroller.style.removeProperty("--chapter-action-top"); scroller.style.removeProperty("--chapter-action-space"); };
  }, [compact, view, phone]);
  // Illustrate this chapter (design turn 191b): the proposal this window holds, dashed on the blocks and listed in the dock's card.
  const illustration = useIllustration(worldId, prodId, chapter);
  const illustrationSheet = useIllustrationSheet(illustration.run);
  const [illustrationLookOpen, setIllustrationLookOpen] = useState(false);
  const chapterLookOpener = useRef<HTMLElement | null>(null);
  const focusChapterAction = (opener: HTMLElement | null) => requestAnimationFrame(() => {
    // A nested return belongs to the still-open parent, never to its inert chapter underneath.
    if (document.activeElement?.closest("dialog[open]")) return;
    const current = opener?.isConnected ? opener : viewLine.current?.querySelector<HTMLElement>('[data-testid="direct-illustrate"]');
    current?.focus({ preventScroll: true });
  });
  const openChapterLooks = () => {
    chapterLookOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setIllustrationLookOpen(true);
  };
  const closeChapterLooks = () => { setIllustrationLookOpen(false); focusChapterAction(chapterLookOpener.current); };
  const closeChapterDirect = () => { audiobook.closeDirect(); focusChapterAction(null); };
  const [chapterExportOpen, setChapterExportOpen] = useState(false);
  const chapterExportOpener = useRef<HTMLElement | null>(null);
  const openChapterExport = () => {
    const active = document.activeElement;
    chapterExportOpener.current = active instanceof HTMLElement && active.matches('[data-testid="audiobook-chapter-export"]:not([role="menuitem"])')
      ? active : document.querySelector<HTMLElement>('[data-testid="direct-illustrate"]');
    setChapterExportOpen(true);
  };
  const closeChapterExport = () => {
    setChapterExportOpen(false);
    // A menu item or the toolbar that opened it can be replaced as takes arrive under the sheet.
    // Resolve the current chapter action when that original control is gone.
    focusChapterAction(chapterExportOpener.current);
  };
  useEffect(() => setChapterExportOpen(false), [chapter.id]);
  // Make a look from a held row of the proposal (design turn 193h, rule 17): the same sheet the Looks opens, for that character.
  const [lookToMake, setLookToMake] = useState<{ key: string; name: string; sheet: string; line: string } | null>(null);
  const audiobook = useChapterAudiobook({
    worldId,
    prodId,
    chapter,
    body: record?.body ?? "",
    cast: voicesRecord,
    record: audiobookRecord.record,
    missing: audiobookRecord.missing,
    reading: production.audiobook?.reading ?? "narrator",
    ...(production.audiobook?.recorded !== undefined ? { recorded: production.audiobook.recorded } : {}),
    ...(production.audiobook?.notes !== undefined ? { notes: production.audiobook.notes } : {}),
    // The chapter reads in its own narrator where it has one, else the book's (R-195).
    ...(chapterNarratorChoice(production.audiobook, chapter.id) !== undefined ? { bookNarrator: chapterNarratorChoice(production.audiobook, chapter.id)! } : {}),
    readingNotes: audiobookReadingNotes(production.audiobook, chapter.id),
    ...(production.audiobook?.requests !== undefined ? { requests: production.audiobook.requests } : {}),
    connection,
    locked: locked || record === null,
    listenLeads: listenLeads(production, chapter.id),
    compact: narrowToolbar,
    // On a phone the Blocks press and its Reset are in the toolbar's ⋯ (design turn 198, rule 10).
    seamsInMenu: phone,
    // Folded where the window is not a tablet's, the reading is the ⋯'s first item (design turn 203).
    ...(narrowToolbar ? { readingInMenu: { open: () => setReadingOpen(true), narrator: narratorName } } : {}),
    // What the Direct and illustrate menu says of each (design turn 194, rule 3), and the run line
    // that takes the menu's place while pictures are read or made.
    illustrate: {
      press: illustration.press,
      busy: illustration.busy,
      again: illustration.run?.state === "proposed",
      state: illustration.run?.state === "proposed" ? `${illustration.proposed.size} to make` : "",
      ...(illustration.run?.state === "reading"
        ? { running: { line: "illustrating…", stop: illustration.stop } }
        : illustration.run?.state === "making" && illustration.run.progress !== undefined
          ? { running: { line: `making pictures · ${illustration.run.progress.made.length} of ${illustration.run.progress.total}`, stop: illustration.stop } }
          : {}),
    },
    looks: { open: openChapterLooks, state: lookState(audiobookRecord.record) },
    export: openChapterExport,
    // Cast the edited paragraphs or the chapter from the view (design turn 198), as the rail does.
    casting: { press: castLinesPress, busy: castingNow },
    // The press waits out the autosave (turn 126's fourth rule, codex on PR 1180): a read of
    // the words on disk while newer ones are on their way would make takes stale on arrival.
    beforeRead: (intent) => {
      if ((draft !== null && draft !== live) || pendingSave.current !== null) {
        audiobookAfterSave.current = intent;
        if (draft !== null && draft !== live) flushSave(draft);
        return false;
      }
      return true;
    },
  });
  // Who a block can be given to (design turn 155b, SPEC-012 R-63): offered while the cast can be
  // written — a pin names a paragraph and an occurrence in the saved prose. A cast stale only in
  // some paragraphs keeps it on (design turn 198, rule 14); the row whose words wait for their
  // paragraph's cast has none. A cast stale whole, from before paragraph hashes, does not.
  const pinChoices = useMemo((): SpeakerChoices | null => {
    if (voicesRecord === null || voicesMoved || castingNow || locked || record === null || connection !== "open") return null;
    const chapterSpeakers = new Map<string, SpeakerChoices["chapter"][number]>();
    for (const row of audiobook.rows) {
      // The lines inside a block of several turns are the chapter's speakers too (issue 3232).
      for (const who of row.speakers ?? []) {
        const sheet = row.block.rows?.find((turn) => turn.sheet === who.key)?.sheet;
        if (!chapterSpeakers.has(who.key)) chapterSpeakers.set(who.key, { key: who.key, label: who.full, ...(sheet !== undefined ? { sheet } : {}), colour: who.colour });
      }
      if (row.speakerKey === null || chapterSpeakers.has(row.speakerKey)) continue;
      chapterSpeakers.set(row.speakerKey, { key: row.speakerKey, label: row.full, ...(row.block.sheet !== undefined ? { sheet: row.block.sheet } : {}), colour: row.colour });
    }
    const cast = world.sheets
      .filter((sheet) => sheet.type === "character" && !sheet.retired && (sheet.production === undefined || sheet.production === prodId) && !chapterSpeakers.has(sheet.id))
      .map((sheet) => ({ sheet: sheet.id, label: sheet.name, voice: sheet.voice === undefined ? null : voiceDisplayLabel(sheet.voice, world), colour: null }));
    return { chapter: [...chapterSpeakers.values()], cast };
  }, [voicesRecord, voicesMoved, castingNow, locked, record, connection, audiobook.rows, world.sheets, prodId]);
  const pinBlock = (row: BlockRow, pick: SpeakerPick, selection?: { from: number; to: number }, turn?: number) => {
    // One turn of a block of several names its own words (issue 3232): the chapter walked turn by
    // turn, each a slice of its paragraph, since a beat's block spans paragraphs none of which holds it.
    const turns = turn === undefined ? null : audiobook.rows.flatMap((candidate) => {
      const marks = candidate.turnMarks;
      return marks === undefined || candidate.block.rows === undefined
        ? [{ paragraph: candidate.block.paragraph, text: candidate.block.text, pressed: false }]
        : candidate.block.rows.map((one, at) => ({ paragraph: marks[at]!.paragraph, text: one.text, pressed: candidate === row && at === turn }));
    });
    const target = turns === null
      ? pinTarget(record?.body ?? "", audiobook.rows.map((candidate) => candidate.block), audiobook.rows.indexOf(row), selection)
      : pinTarget(record?.body ?? "", turns, turns.findIndex((one) => one.pressed));
    if (target === null) return;
    setVoicePin(worldId, prodId, chapter.file, { ...target, ...pick });
  };
  const [quoteReviewOpen, setQuoteReviewOpen] = useState(false);
  useEffect(() => setQuoteReviewOpen(false), [chapter.id]);
  const quotesToReview = useMemo(() => voicesMoved ? [] : unassignedQuotes(record?.body ?? "", voicesRecord), [record?.body, voicesRecord, voicesMoved]);
  // A recorded speaker's lines out and back (turn 155d), opened from the block's Takes panel.
  const [linesFor, setLinesFor] = useState<{ speaker: string; label: string } | null>(null);
  // One narrator performs the cast (turn 155g): the speaker whose note row is focused, and the
  // book's narrator dialog, opened from the Narration row (R-46).
  const [performer, setPerformer] = useState<string | null>(null);
  const [narratorOpen, setNarratorOpen] = useState(false);
  const audiobookColumn = useRef<HTMLDivElement | null>(null);
  const blockOpener = useRef<HTMLElement | null>(null);
  // Closing the responsive inspector puts it away, not the passage (approved journey A).
  // The key keeps a hidden inspector hidden across resize, while selecting another opens it.
  const [hiddenBlock, setHiddenBlock] = useState<string | null>(null);
  useEffect(() => setHiddenBlock(null), [chapter.id]);
  const selectBlock = (key: string) => { setHiddenBlock(null); audiobook.setSelected(key); };
  const closeBlock = () => {
    if (blockSheet) setHiddenBlock(audiobook.selected);
    else audiobook.setSelected(null);
    // The modal sheet restores its own opener; the inline panel has no modal focus lifecycle.
    if (!blockSheet && blockOpener.current?.isConnected) blockOpener.current.focus({ preventScroll: true });
  };
  audiobookResume.current = audiobook.resume;
  const directionStands = audiobook.directedBlocks > 0;
  const worldSlug = world.meta.slug;
  const read = {
    ...pageRead,
    begin: () => {
      if (draft !== null && draft !== live) {
        readAfterSave.current = true;
        flushSave(draft);
        return;
      }
      pageRead.begin();
    },
    beginShipped: () => {
      if (draft !== null && draft !== live) {
        flushSave(draft);
        return;
      }
      pageRead.beginShipped();
    },
  };

  // Loaded outlines are planning text. A changed manuscript replacement counts while being
  // typed, matching the status transition its normal save will make (issue 1960).
  const savedStatus = record?.drafted === true ? "drafted" : chapter.status;
  const manuscriptStatus = savedStatus === "outlined" && text.trim() !== "" && text.trim() !== live.trim() ? "drafted" : savedStatus;
  const words = record === null ? (chapter.words ?? 0) : chapterManuscriptWords(text, manuscriptStatus);
  // A chapter is drafted once it has words, as the Chapters list counts it (issue 1827): the stored
  // status stays "planned" until the author sets one, which read as a chapter not yet written.
  const shownStatus = manuscriptStatus === "planned" && words > 0 ? "drafted" : manuscriptStatus;
  const activeChapters = production.chapters.filter((c) => !c.retired);
  const bookWords = activeChapters.reduce((sum, c) => sum + (c.words ?? 0), 0);
  const target = targetWords(production.story?.targetLength, activeChapters.length);
  // The chapter's goal and where it came from (SPEC-056 D-2), derived on every read.
  const goal = chapterGoal(chapter, production.story?.targetLength, activeChapters);
  // The chapters either side, in order, for the writing bar's arrows (R-7).
  const at = activeChapters.findIndex((c) => c.id === chapter.id);
  const previousChapter = at > 0 ? activeChapters[at - 1]! : null;
  const nextChapter = at >= 0 && at < activeChapters.length - 1 ? activeChapters[at + 1]! : null;
  const progressDays = production.progress && !("unreadable" in production.progress) ? production.progress.days : null;
  const wordsToday = progressDays?.[storyProgressDay(new Date())] ?? 0;
  // The versions a snapshot exists for, newest first — read off the open answer, never counted
  // down from the number, so no Restore is offered that would silently fail.
  const history = useMemo(() => [...(record?.versions ?? [])].sort((a, b) => b - a).slice(0, 12), [record?.versions]);

  /*
   * Arke's dock, by view (design turn 194, rule 13). The Manuscript keeps it open at 1100 and wider;
   * Audiobook and Timing start with it put away, the list and the panel taking its room. Whatever the
   * author does with it is remembered on this device for that view, so opening it in Audiobook keeps
   * it open there next time. It used to be one `useState(!compact)`, forgotten on every visit, which
   * put the thread over a list that needed the width. Narrow, the dock is a sheet and starts closed.
   */
  const [dockByView, setDockByView] = useState(rememberedDocks);
  const [compactDock, setCompactDock] = useState(false);
  /*
   * The app's Chat (turn 227, SPEC-056 R-3/R-42) is opened from the titlebar and holds the chapter's
   * conversation; the page keeps its thread mounted out of sight to supply the subject and asks,
   * and draws no column of its own. Rendered without the app's provider (the screen on its own),
   * the dock stays as it was.
   */
  const globalChat = useGlobalChat();
  const dock = globalChat ? false : compact ? compactDock : dockByView[view];
  const setDock = useCallback((open: boolean) => {
    if (globalChat) {
      if (open) globalChat.open();
      return;
    }
    if (compact) {
      setCompactDock(open);
      return;
    }
    setDockByView((held) => ({ ...held, [view]: open }));
    rememberDock(view, open);
  }, [compact, view, globalChat]);
  useHoldArkeHalf(half && dock);
  const chatOpen = useSyncExternalStore(globalChat?.subscribe ?? noSubscribe, () => globalChat?.getSnapshot().open ?? false, () => false);
  // With the thread beside the page a selection is its subject there, so no ask bar is drawn over it.
  const chatBeside = globalChat ? chatOpen : half && dock;
  const [passageLine, setPassageLine] = useState("");
  /*
   * The plan (turn 127): typed where it reads and saved in place, one write for every field.
   * A fact proposed is said into the production thread in the author's name — handed to the
   * dock as its opening line, which says it once per mount, so the dock is keyed by the press.
   */
  const plan = (changes: Parameters<typeof editChapterPlan>[3]) => editChapterPlan(worldId, prodId, chapter.file, changes);
  const [say, setSay] = useState<{ line: string; seq: number } | null>(null);
  const implies = chapter.implies ?? [];
  const stale = overviewMoved(chapter, production.story);
  // An opened chapter with no words: the plan sits at the top of its page (R-32); a just-made one
  // opens with its title selected so typing replaces `Untitled`.
  const emptyChapter = record !== null && (record.body ?? "").trim() === "" && stagedDraft === undefined;
  const freshChapter = emptyChapter && chapter.title === "Untitled" && (record?.version ?? chapter.version) === 1;
  // New character… (D-4): character creation, then back here with the name; the point of view is
  // chosen when that character's sheet arrives (below).
  const newCharacter = () => navigate(`/w/${encodeURIComponent(worldId)}/cast/new?then=${encodeURIComponent(`/w/${worldId}/p/${prodId}/story/chapters/${chapter.id}`)}`);
  /*
   * Back from New character… (D-4). Creating a character stages its sheet for review rather than
   * writing one (codex on PR 1799), so the chapter holds that review where the author is, and the
   * point of view is set to the sheet the accepted proposal creates: found by the proposal's path,
   * never by a name an older sheet or another book's guest might share. The name only finds the
   * staged proposal once it arrives; from then on the address carries its path.
   */
  const povName = searchParams.get("pov-name");
  const povSince = searchParams.get("pov-since");
  const povPath = searchParams.get("pov-path");
  useEffect(() => {
    if (povName === null) return;
    const wanted = povName.trim().toLowerCase();
    // Only a proposal staged since the press: a few seconds' grace for the two clocks.
    const since = povSince === null ? Number.NaN : Date.parse(povSince) - 5_000;
    const created = new Map(world.proposals.map((staged) => [staged.proposal.id, Date.parse(staged.proposal.created)]));
    const staged = pendingSheets(world.proposals, "character", world.conversations)
      .findLast((sheet) => sheet.name.trim().toLowerCase() === wanted && (sheet.production === undefined || sheet.production === prodId)
        && (Number.isNaN(since) || (created.get(sheet.proposalId) ?? 0) >= since));
    if (staged === undefined) return;
    setSearchParams((params) => {
      const next = new URLSearchParams(params);
      next.delete("pov-name");
      next.delete("pov-since");
      next.set("pov-path", staged.path);
      return next;
    }, { replace: true });
  }, [povName, povSince, world.proposals, world.conversations, prodId, setSearchParams]);
  useEffect(() => {
    if (povPath === null) return;
    const id = /^characters\/([^/]+)\.md$/.exec(povPath)?.[1];
    const sheet = id === undefined ? undefined : world.sheets.find((candidate) => candidate.id === id && candidate.type === "character");
    if (sheet === undefined) return;
    if (chapter.pov !== sheet.id) editChapterPlan(worldId, prodId, chapter.file, { pov: sheet.id });
    setSearchParams((params) => { const next = new URLSearchParams(params); next.delete("pov-path"); return next; }, { replace: true });
  }, [povPath, world.sheets, chapter.pov, chapter.file, worldId, prodId, setSearchParams]);
  const povProposal = povPath === null ? undefined : world.proposals.find((staged) => staged.proposal.targets.some((target) => target.path === povPath));
  const povReview = povProposal === undefined ? null : (
    <section className="fy-bible__panel fy-ch__povreview" data-testid="chapter-new-character">
      <h2 className="fy-bible__paneltitle">New character</h2>
      <ConnectedProposalPanel staged={povProposal} />
    </section>
  );
  const characters = world.sheets.filter(
    (sheet) => sheet.type === "character" && !sheet.retired && (sheet.production === undefined || sheet.production === prodId),
  );
  const draws = chapter.draws ?? { sheets: [], canon: [] };
  const drawsEmpty = draws.sheets.length === 0 && draws.canon.length === 0;
  const chapterLabel = `chapter ${String(chapter.order).padStart(2, "0")}`;
  // The chapter as the book calls it wherever a person reads its name (SPEC-047 R-2): by place, an
  // unnumbered prologue first had Iwo Road named "Chapter 24" under its heading "Chapter 23 · Iwo
  // Road" (issue 3240). `chapterLabel` stays the words the dock's asks have always begun with.
  const called = chapterCalled(production.chapters, chapter);
  /* The style the book is written in (turn 128), said in one line beside the manuscript. */
  const style = production.proseStyle ?? null;

  /*
   * After this chapter (turn 129, SPEC-012 §2.4.1): the record beside the chapter, read with it,
   * and replaced by the one a derivation finishes with, so the lines are here without a second
   * read. Stale when the summary's hash has moved past the record's — a direct save keeps the
   * version, so the hash decides. The press flushes the editor first and waits for its save to
   * land, as Read the chapter does, so a record is never paid for against words the screen had
   * left behind; a second press while one runs does nothing, and every ending short of derived
   * leaves the last record standing and says so.
   */
  const derivingState = useDeriving()[`${worldId}/${prodId}/${chapter.id}`];
  useEffect(() => {
    if (derivingState?.state === "derived" && derivingState.record !== undefined) setFinishedRecord(derivingState.record);
  }, [derivingState]);
  const continuity = useMemo((): ChapterContinuity | "unreadable" | null => {
    const opened = record?.continuity ?? null;
    if (finishedRecord === null) return opened;
    if (opened === null || opened === "unreadable" || finishedRecord.derivedAt >= opened.derivedAt) return finishedRecord;
    return opened;
  }, [record?.continuity, finishedRecord]);
  const derivingNow = derivingState?.state === "deriving";
  const continuityRecord = continuity === "unreadable" ? null : continuity;
  // The record is keyed to the prose, and the summary carries the prose's own hash (R-39).
  const continuityStale = continuityRecord !== null && chapter.bodyHash !== undefined && chapter.bodyHash !== continuityRecord.hash;
  // Every ending short of derived is said where chapter moved is said (codex on PR 907): a
  // stop as much as a failure, so a press that ended a run sees that it ended.
  const deriveNote =
    derivingState?.state === "unavailable" || derivingState?.state === "failed"
      ? `could not derive · ${derivingState.reason ?? "the run failed"}`
      : derivingState?.state === "stopped"
        ? "stopped · the last record stands"
        : null;
  const derive = () => {
    // A record is derived from the saved chapter, never from a draft standing in its place
    // (codex on PR 907): while one waits the press is disabled, as Read the chapter is.
    if (derivingNow || locked) return;
    // A save still in flight is waited for even when the editor has come back to the saved
    // words (codex on PR 907, round five): the run reads what finally lands, never the middle.
    if ((draft !== null && draft !== live) || pendingSave.current !== null) {
      deriveAfterSave.current = true;
      if (draft !== null && draft !== live) flushSave(draft);
      return;
    }
    deriveContinuity(worldId, prodId, chapter.file);
  };
  const sheetName = (id: string) => world.sheets.find((sheet) => sheet.id === id)?.name ?? id;
  // A name the cast did not know when the record was read, and knows now (codex on turn 129):
  // the record is not stale, and Derive again is how the name becomes a column.
  const sheetNow = (who: { character: string; sheet?: string }) =>
    who.sheet === undefined &&
    world.sheets.some((sheet) => sheet.type === "character" && !sheet.retired && sheet.name.trim().toLowerCase() === who.character.trim().toLowerCase());
  const named = (who: { character: string; sheet?: string }) => sheetName(who.sheet ?? who.character);
  const placedFirst = continuityRecord?.characters[0];
  const placedSecond = continuityRecord?.characters[1] ?? placedFirst;

  /*
   * The passage selected (turn 128): the words, which become the dock's subject, and where they
   * end, for the press beside them. The words rather than positions, because what is said about
   * them goes into the production's thread, which never sees the editor.
   */
  const [selection, setSelection] = useState<{ text: string; paragraph: number | null; top: number; left: number; end: boolean } | null>(null);
  // Any selection, passage or not (R-22): the bar formats whatever is selected, and Ask Arke says
  // in its tooltip why a selection that is not a passage cannot be asked about.
  const [marked, setMarked] = useState<{ text: string; offset?: number; refused: string | null; at: BarAt } | null>(null);
  const editorRef = useRef<Editor | null>(null);
  // Whether the page holds the caret: the phone's format bar stands only while it does (R-46).
  const [writing, setWriting] = useState(false);
  // The bar reads the marks at the caret, so it follows each transaction while it stands.
  const [, setMarksAt] = useState(0);
  // Only where the bar is drawn (codex on PR 1814): elsewhere each caret move would redraw the page.
  const formatBarShown = phone && view === "manuscript";
  useEffect(() => {
    const editor = editorRef.current;
    if (!writing || !formatBarShown || editor === null) return;
    const follow = () => setMarksAt((count) => count + 1);
    editor.on("transaction", follow);
    return () => void editor.off("transaction", follow);
  }, [writing, formatBarShown]);
  // When the editor last moved, so a Continue can wait for its words to be handed on.
  const lastTyped = useRef(0);
  const manuscriptRef = useRef<HTMLDivElement | null>(null);
  // The paragraph rides with the words (codex on turn 128): the coordinator looks for the passage
  // there and only there, so an occurrence elsewhere can never be the one changed.
  const onSelect = useCallback((text: string | null, paragraph: number | null = null, source?: HTMLTextAreaElement) => {
    const subject = passageSubject(text);
    const at = source === undefined ? askAt(manuscriptRef.current) : askAtSource(manuscriptRef.current, source);
    // Native selection may collapse when the ask field receives focus. Keep its captured subject:
    // the bar's field, or the dock's while it is the hinge half and the bar is not drawn (202).
    const inAsk = document.activeElement?.closest(half ? ".fy-passage-ask, .fy-season-arke-sheet" : ".fy-passage-ask");
    if (subject !== null || !coarse || !inAsk) setSelection(subject === null ? null : { text: subject, paragraph, ...at });
    const words = text?.trim() ?? "";
    setMarked(words === "" ? null : { text: words, offset: source && text ? source.selectionStart + text.length - text.trimStart().length : undefined, refused: subject === null ? (passageRefusal(words) ?? "Select a passage") : null, at: source === undefined ? barAt(manuscriptRef.current, at) : barFromAnchor(at) });
    // A subject flushes the pending autosave, as Read the chapter does (codex on turn 128): the
    // words the thread hears must be the words the coordinator will find, and an ask sent inside
    // the autosave window would otherwise quote prose the file does not hold yet.
    if (subject !== null && timer.current !== null && draftRef.current !== null) flushSave(draftRef.current);
  }, [flushSave, coarse, half]);
  // The words come from the text the editor holds, not the element's value: the two are the same
  // string in a browser, and only the first is there under test.
  const onTextareaSelect = (e: { currentTarget: HTMLTextAreaElement }) => {
    const { selectionStart, selectionEnd } = e.currentTarget;
    const selected = text.slice(selectionStart, selectionEnd);
    // Anchored at the first word the ask quotes (codex on PR 1232): a drag begun on the blank line
    // before a paragraph is trimmed to that paragraph's words, and must be placed in it too.
    const lead = selected.length - selected.trimStart().length;
    onSelect(selectionStart === selectionEnd ? null : selected, paragraphAt(text, selectionStart + lead), e.currentTarget);
  };
  useEffect(() => {
    const selected = () => {
      const area = document.activeElement;
      if (area?.tagName === "TEXTAREA" && manuscriptRef.current?.contains(area)) onTextareaSelect({ currentTarget: area as HTMLTextAreaElement });
    };
    document.addEventListener("selectionchange", selected);
    return () => document.removeEventListener("selectionchange", selected);
  }, [text, onSelect]);
  useLayoutEffect(() => {
    const area = manuscriptRef.current?.querySelector<HTMLTextAreaElement>(".fy-ch__source");
    if (!area || !compact) return;
    const fit = () => { area.style.height = "auto"; area.style.height = `${area.scrollHeight}px`; };
    fit();
    window.addEventListener("resize", fit);
    return () => { window.removeEventListener("resize", fit); area.style.height = ""; };
  }, [compact, text, view, richMode]);
  useEffect(() => {
    // Locked, or another chapter: the selection, and the bar over it, are gone (codex on PR 1804).
    if (locked) {
      setSelection(null);
      setMarked(null);
    }
  }, [locked]);
  useEffect(() => setMarked(null), [chapter.id]);
  const passage = selection?.text ?? null;
  /*
   * What the dock is about and what it says first: the passage, when one is selected. The dock's
   * own quick asks read these at the send; the menu's are fixed at the press (codex on PR 1232),
   * because an ask that has to wait is still about the passage it was pressed on.
   */
  const dockSubject: WorldChatSubject = passage === null
    ? { kind: "chapter", chapterId: chapter.id }
    : { kind: "passage", chapterId: chapter.id, ...(selection?.paragraph ? { paragraph: selection.paragraph } : {}), text: passage };
  const draftPrompt = (label: string) => ({ label, press: () => askContinue("draft", label) });
  const [nameAsk, setNameAsk] = useState<string | null>(null);
  // A name is Chat's subject until Chat is put away or the page moves on (codex on PR 1800).
  useEffect(() => setNameAsk(null), [chapter.id, view]);
  const chatShown = globalChat ? chatOpen : dock;
  useEffect(() => {
    if (!chatShown) setNameAsk(null);
  }, [chatShown]);
  const dockPrefix = passage === null && nameAsk !== null
    ? `About ${nameAsk} in ${chapterLabel}:`
    : passage !== null
    ? `About this passage in ${chapterLabel}${selection?.paragraph ? `, paragraph ${selection.paragraph}` : ""}: «${passage}»`
    : `About ${chapterLabel}:`;
  // The dock's head, and the sheet's on a phone: Arke names what it is about (126a, 172a, 195g).
  const dockTitle = `Arke · ${called}`;
  /*
   * An ask from the menu beside the selection. The page holds it, not the dock, until the dock
   * says it is done with it (codex on PR 1232): putting the dock away while it waits, or while
   * the thread has yet to show it, loses nothing.
   */
  const askKey = parkedKey(worldId, prodId, path);
  const [ask, setAskState] = useState<DockAsk | null>(() => heldAsks.get(askKey) ?? null);
  const setAsk = useCallback((next: DockAsk | null) => {
    // A quiet ask is the page's rewrite (SPEC-056 R-24): said so on its subject, the coordinator
    // holds the answer to a revision rather than accepting wording in the reply (issue 1827).
    const said = next?.quiet === true && next.subject?.kind === "passage" && next.subject.intent === undefined
      ? { ...next, subject: { ...next.subject, intent: "revise" as const } }
      : next;
    if (said === null) heldAsks.delete(askKey);
    else heldAsks.set(askKey, said);
    setAskState(said);
  }, [askKey]);
  // The screen's own copy takes its answer too, for a dock put away while it came.
  useEffect(() => subscribeWorldChatSendResults((result) => {
    setAskState((held) => (held?.sent?.requestId === result.requestId
      ? { ...held, answered: result.admitted, ...(!result.admitted && result.detail !== undefined ? { why: result.detail } : {}) }
      : held));
  }), []);
  /*
   * A quiet ask whose turn has ended with nothing staged is answered in Chat (issue 1827): words
   * in the reply, a passage that cannot be revised, or a failure. The page stops waiting and opens
   * Chat on that answer, as it does for an ask the thread declined. A turn that staged an action
   * is left to the revision's arrival, which the page already waits for.
   */
  const thread = useStoreSelector(store => store.state?.worldChat) ?? null;
  useEffect(() => {
    const turn = awaitedAsks.get(path)?.turn;
    if (turn === undefined || thread === null || thread.conversationId !== turn.conversationId) return;
    const failed = thread.lastFailure?.turnId === turn.turnId;
    const answered = thread.messages.some((message) => message.role === "studio" && message.turnId === turn.turnId);
    // Stopped, it leaves neither a reply nor a failure (codex on PR 1830): its line is in the thread
    // and nothing runs any more, so it has ended all the same.
    const stopped = !failed && !answered && thread.runStatus !== "running" && thread.messages.some((message) => message.turnId === turn.turnId);
    if (!failed && !answered && !stopped) return;
    if (answered && (thread.actions ?? []).some((action) => action.turnId === turn.turnId)) return;
    awaitedAsks.delete(path);
    setTagged((count) => count + 1);
    setDock(true);
  }, [thread, path, setDock]);
  // Any ask held is about the passage it was pressed on, waiting, sent or not taken (codex on
  // PR 1232): the dock says so, whatever is selected by then.
  const shownSubject = ask?.subject ?? dockSubject;
  // One ask at a time (codex on PR 1232): a second press would replace one still waiting or
  // being answered, and a refusal or a lost answer would then have nowhere to be shown. A line
  // only started, or one shown as not sent, is the author's to replace.
  // A quiet ask taken by the thread is still being answered until its turn ends (issue 1827): the
  // dock lets go of it on admission, long before the revision or the reply comes.
  const asking = (ask !== null && ask.draft !== true && ask.declined !== true) || awaitedAsks.get(path)?.turn !== undefined;
  // Draws on is changed in the thread (turn 126): Add only starts the line there, for the author
  // to finish with what the chapter draws on.
  const askDraws = () => {
    setDock(true);
    setAsk({ press: crypto.randomUUID(), line: DRAWS_ON_LINE, text: `${dockPrefix} ${DRAWS_ON_LINE}`, draft: true });
  };
  const askPassage = (action: PassageAction) => {
    // A rewrite comes back into the page (R-24), so the app's Chat stays where it is; a reply, a
    // line to finish, and the page's own dock (no app Chat) open it.
    if (!globalChat || action.replyOnly || action.draft) setDock(true);
    if (!action.replyOnly && !action.draft && dockSubject.kind === "passage") lastRewrites.set(path, { line: action.line, subject: dockSubject });
    const press = crypto.randomUUID();
    if (!action.replyOnly && !action.draft) awaitedAsks.set(path, { ask: "rewrite", root: null, known: passageRevisions(world.proposals, path).map((entry) => entry.proposal.id), press });
    setAsk({
      press,
      line: action.line,
      text: `${dockPrefix} ${action.line}`,
      subject: dockSubject,
      ...(action.replyOnly ? { replyOnly: true } : {}),
      ...(action.draft ? { draft: true } : {}),
      ...(!action.replyOnly && !action.draft ? { quiet: true } : {}),
    });
  };

  /*
   * A passage waits (turn 128): the staged draft changes one span and leaves the rest of the
   * chapter as it was. Drawn from the review's before and proposed; a draft that changes more
   * than one span is a draft, and is drawn as one.
   */
  // Only when the action was a passage (its origin says so): a chapter recast between an
  // untouched opening and closing has one span too, and is a draft.
  const passageChange: ChangedSpan | null =
    stagedDraft === undefined || stagedDraft.staged.proposal.origin?.gesture !== "passage-revision"
      ? null
      : heldRewrite && stagedDraft.before !== null && stagedDraft.body !== null
        ? changedSpan(stagedDraft.before, stagedDraft.body) : passageOf(stagedDraft.before, stagedDraft.body);
  const waiting = stagedDraft === undefined ? null : passageChange === null ? "draft" : "passage";

  /*
   * Keeping part of a passage: the revision taken apart into edits, each kept until the author
   * refuses it. Only a revision of two edits or more offers the choice — one edit refused is a
   * discard, which the card already has. What is refused belongs to the draft revision it was
   * chosen against, so a revision that moves (the part kept, landed) starts every edit kept.
   */
  const segments = useMemo(
    (): PassageSegment[] => (passageChange === null ? [] : passageDiff(passageChange.before, passageChange.after)),
    [passageChange?.before, passageChange?.after],
  );
  const editCount = segments.filter((segment) => segment.kind === "edit").length;
  const inserted = useMemo(() => {
    let offset = passageChange?.start ?? 0;
    return segments.map(segment => {
      const start = offset;
      offset += segment.kind === "same" ? segment.text.length : segment.after.length;
      return segment.kind === "edit" ? markedInsertion(segment.after, start, scoredBody && !rewriteAttempt?.checkError ? rewriteAttempt?.newTells : undefined) : null;
    });
  }, [segments, passageChange?.start, scoredBody, rewriteAttempt]);
  const passageParagraphs = stagedDraft === undefined ? [] : paragraphSpans(stagedDraft.body ?? live);
  const anchorParagraph = passageChange === null
    ? -1
    : passageParagraphs.findIndex((paragraph) => paragraph.end >= passageChange.start && paragraph.start <= passageChange.start + Math.max(passageChange.after.length, 1));
  const choosing = stagedDraft !== undefined && passageChange !== null && editCount > 1;
  // A passage that removes whole paragraphs has no replacement to stand in their place: what it
  // removes is drawn struck instead, or the page would show nothing to decide (codex on PR 1232).
  // Read from its one edit rather than the span, which is widened to whole words and so carries
  // the next paragraph's first word when the cut is in the chapter's middle. Told by a line
  // break among what goes: words cut inside a paragraph still mark the paragraph, as always.
  const lone = editCount === 1 ? segments.find((segment) => segment.kind === "edit") : undefined;
  const removed = lone?.kind === "edit" && lone.after.trim() === "" && lone.before.includes("\n") ? lone.before.trim() : null;
  const cut = removed !== null;
  const struck = removed === null ? null : <p className="fy-ch__passage"><del>{removed}</del></p>;
  const edits = () =>
    segments.map((segment, n) =>
      segment.kind === "same" ? (
        <span key={n}>{segment.text}</span>
      ) : heldRewrite ? (
        <span key={n} className={cx("fy-ch__rewrite-edit", refused.has(segment.index) && "fy-ch__edit--refused")}
          {...(choosing ? { role: "button", tabIndex: 0, "aria-pressed": !refused.has(segment.index), "aria-disabled": pending,
            title: refused.has(segment.index) ? "Refused · press to keep" : "Kept · press to refuse",
            onClick: () => { if (!pending) toggleEdit(segment.index); },
            onKeyDown: (event: React.KeyboardEvent) => {
              if (event.key === " " || event.key === "Enter") { event.preventDefault(); if (!pending) toggleEdit(segment.index); }
            } } : {})}>
          {segment.before && <del>{segment.before}</del>}{segment.after && <ins>{inserted[n]}</ins>}
        </span>
      ) : (
        <button
          key={n}
          type="button"
          // Held while a keep is in flight (codex on PR 1232): what lands is
          // what was pressed, never a choice changed after it.
          disabled={keeping !== null || accepting !== null}
          className={cx("fy-ch__edit", refused.has(segment.index) && "fy-ch__edit--refused")}
          aria-pressed={!refused.has(segment.index)}
          title={refused.has(segment.index) ? "Refused · press to keep" : "Kept · press to refuse"}
          onClick={() => toggleEdit(segment.index)}
        >
          {segment.before !== "" && <del>{segment.before}</del>}
          {segment.after !== "" && <ins>{inserted[n]}</ins>}
          {coarse && <span className="fy-ch__edit-state">{refused.has(segment.index) ? "Refused" : "Kept"}</span>}
        </button>
      ),
    );
  // The passage is in the key as well as the revision (codex on PR 1232): an authoring run can
  // rewrite the staged file without moving the revision, and an index refused against one set of
  // edits must never refuse a different edit of the next.
  const choiceKey = stagedDraft === undefined || passageChange === null
    ? null
    : `${stagedDraft.staged.proposal.id}:${stagedDraft.staged.proposal.draftRevision}:${passageChange.before}\u0000${passageChange.after}`;
  const [refusedFor, setRefusedFor] = useState<{ key: string | null; refused: ReadonlySet<number> }>({ key: null, refused: new Set() });
  const refused = choosing && refusedFor.key === choiceKey ? refusedFor.refused : NONE_REFUSED;
  const keptCount = editCount - refused.size;
  const toggleEdit = (index: number) => {
    const next = new Set(refused);
    if (!next.delete(index)) next.add(index);
    setRefusedFor({ key: choiceKey, refused: next });
  };
  /*
   * Accepting part is two presses the author makes as one: the part is kept through the gate,
   * and once it lands, the revision it landed as is accepted. A refusal of the first (a notice
   * for the proposal, new since the press) ends it there, said on the card, and accepts nothing.
   * A newer revision alone is not proof the keep landed (codex on PR 1232): another window can
   * move the draft on, and this keep is then refused as stale in the same breath. So the refusal
   * is looked at first, and a revision is accepted only when its passage is the one this press
   * composed — anything else is somebody else's draft, and the author decides it afresh.
   */
  const notices = useGateNotices();
  const [keeping, setKeepingState] = useState<HeldKeep | null>(() => heldKeeps.get(parkedKey(worldId, prodId, path)) ?? null);
  const setKeeping = (next: HeldKeep | null) => {
    const key = parkedKey(worldId, prodId, path);
    // A settled request's answer is no longer wanted; the store keeps it until told so.
    const was = heldKeeps.get(key)?.request.requestId;
    if (was !== undefined && was !== next?.request.requestId) forgetGateRequest(was);
    if (next === null) heldKeeps.delete(key);
    else heldKeeps.set(key, next);
    setKeepingState(next);
  };
  // A keep sent into a connection that then dropped has no answer coming (codex on PR 1232): the
  // rejoin brings the snapshot as it was, so the wait ends with the connection, not with a reply.
  // The keep's own proposal, whether or not a newer draft has since taken the card (codex on PR
  // 1232): the keep can still land on it, and its accept is still owed.
  const kept = keeping === null ? undefined : stagedChapterDraft(world.proposals, path, keeping.id);
  const keptRevision = kept?.staged.proposal.draftRevision;
  const keptBody = kept?.body ?? null;
  useEffect(() => {
    if (keeping === null) return;
    if (kept === undefined) setKeeping(null);
    else if (keptRevision !== undefined && keptRevision > keeping.revision) {
      // Only the keep's own revision is accepted, and fenced to it (codex on PR 1232): the keep
      // moves the draft exactly one revision, so a later one carries some other edit too —
      // perhaps to a field the prose does not show — and is left for the author. One moved on
      // again before the accept reaches the gate is refused there as stale. The accept holds the
      // controls in its turn, so nothing races it between the two (codex on PR 1232).
      const requestId = crypto.randomUUID();
      if (keptRevision === keeping.revision + 1 && keptBody === keeping.expected
        && acceptProposal(worldId, keeping.id, keeping.confirm, keptRevision, requestId)) {
        setAccepting({ id: keeping.id, requestId, revision: keptRevision, ...(keeping.confirm !== undefined ? { confirm: keeping.confirm } : {}) });
      }
      setKeeping(null);
    } else if (gateAnswered(keeping.request.requestId)) {
      setKeeping(null);
    } else if (connection === "open" && rejoins !== keeping.rejoins) {
      // A rejoin does not say whether the keep landed (codex on PR 1232): it may have reached the
      // gate before the drop and still be writing. Sent again under its own id, the gate makes
      // the same edit once — landed already, it answers with it; lost, it lands now.
      const { requestId, path: keptPath, span, kept } = keeping.request;
      if (updateProposalPassage(worldId, keeping.id, keptPath, span, kept, keeping.revision, requestId)) {
        setKeeping({ ...keeping, rejoins });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keeping, connection, rejoins, kept === undefined, keptRevision, keptBody, notices, worldId]);
  /*
   * A whole accept in flight holds the choices too (codex on PR 1232): toggled after the press,
   * they would show a count the gate is not accepting. It is fenced to the revision on screen,
   * and held until the proposal is gone or the gate refuses this request by its id.
   */
  // Held outside the screen, like the keep (codex on PR 1232): back on the chapter while it runs,
  // the other decisions still wait. Settled by the proposal going or by its own refusal; a rejoin
  // that may have lost the answer sends the same accept again, fenced to the same revision, which
  // cannot land twice — accepted already, the proposal is gone.
  const [accepting, setAcceptingState] = useState<HeldAccept | null>(() => heldAccepts.get(parkedKey(worldId, prodId, path)) ?? null);
  const setAccepting = (next: Omit<HeldAccept, "rejoins"> | null) => {
    const key = parkedKey(worldId, prodId, path);
    const was = heldAccepts.get(key)?.requestId;
    if (was !== undefined && was !== next?.requestId) forgetGateRequest(was);
    const held = next === null ? null : { ...next, rejoins };
    if (held === null) heldAccepts.delete(key);
    else heldAccepts.set(key, held);
    setAcceptingState(held);
  };
  // Its own proposal too: gone is accepted (or discarded); a newer draft on the card is not.
  const acceptingGone = accepting !== null && stagedChapterDraft(world.proposals, path, accepting.id) === undefined;
  useEffect(() => {
    if (accepting === null) return;
    if (acceptingGone || gateAnswered(accepting.requestId)) setAccepting(null);
    else if (connection === "open" && rejoins !== accepting.rejoins
      && acceptProposal(worldId, accepting.id, accepting.confirm, accepting.revision, accepting.requestId)) {
      setAccepting(accepting);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accepting, connection, rejoins, acceptingGone, notices]);
  // Every passage accept is fenced to the revision on screen (codex on PR 1232), one edit or many.
  const pending = keeping !== null || accepting !== null;
  /*
   * Decided on the page (SPEC-056 R-24, R-27): in the writing room, a change with nothing else to
   * confirm. One that ripples into other files still goes to Chat's card, where its consequences
   * are shown and confirmed before it lands.
   */
  // Every staged proposal carries a preview, empty when nothing ripples (codex on PR 1806).
  const decidedOnPage = view === "manuscript" && (!phone || !!heldRewrite) && !earlierDraft && stagedDraft !== undefined && (stagedDraft.staged.ripple?.items.length ?? 0) === 0;
  // What a draft adds after the saved prose, when it only adds; null when it rewrites.
  const draftAdds = stagedDraft === undefined || passageChange !== null || live.trim() === "" ? null
    : (stagedDraft.body ?? "").startsWith(live.trimEnd()) ? (stagedDraft.body ?? "").slice(live.trimEnd().length) : null;
  const ghostNote = useId();
  const versionAt = stagedDraft === undefined ? -1 : versions.indexOf(stagedDraft.staged.proposal.id);
  // A version asked for stands until one lands or the ask is refused: the thread takes the ask long
  // before the version is written, and a second press meanwhile would ask for a fourth (codex on PR 1807).
  const awaitingVersion = awaitedAsks.get(path);
  const versionRoot = stagedDraft === undefined ? null : (askTags.get(stagedDraft.staged.proposal.id)?.root ?? stagedDraft.staged.proposal.id);
  const versionAsk = ask !== null && awaitingVersion !== undefined && ask.press === awaitingVersion.press ? ask : null;
  const versionRefused = versionAsk?.answered === false || versionAsk?.declined === true;
  // A refused ask awaits nothing; the earlier versions remain.
  useEffect(() => {
    if (versionRefused) awaitedAsks.delete(path);
  }, [versionRefused, path]);
  const versionWanted = awaitingVersion !== undefined && awaitingVersion.root !== null && awaitingVersion.root === versionRoot && !versionRefused;
  const askVersion = () => {
    if (stagedDraft?.staged.proposal.source === "Arke rewrite" || passageChange === null || versionRoot === null || versions.length >= MAX_VERSIONS || asking || versionWanted) return;
    const paragraph = anchorParagraph >= 0 ? anchorParagraph + 1 : undefined;
    // The ask remembered here is reused only for its own passage (codex on PR 1807).
    const remembered = lastRewrites.get(path);
    const memory = remembered?.subject.kind === "passage" && remembered.subject.paragraph === paragraph ? remembered : undefined;
    // Without the ask that made it (asked in Chat, say), the passage is the paragraph the change is in.
    const paragraphText = anchorParagraph >= 0 ? paragraphSpans(stagedDraft?.before ?? live)[anchorParagraph]?.text.trim() : undefined;
    const subject: WorldChatSubject = memory?.subject ?? { kind: "passage", chapterId: chapter.id, ...(paragraph !== undefined ? { paragraph } : {}), text: (paragraphText || passageChange.before.trim() || passageChange.after.trim()).slice(0, 1_200) };
    const quoted = subject.kind === "passage" ? subject.text : passageChange.before.trim();
    const where = subject.kind === "passage" && subject.paragraph !== undefined ? `, paragraph ${subject.paragraph}` : "";
    const line = `${memory?.line ?? "Revise this"}. Another version, different from the one shown.`;
    const press = crypto.randomUUID();
    awaitedAsks.set(path, { ask: askTags.get(versionRoot)?.ask ?? "rewrite", root: versionRoot, known: passageRevisions(world.proposals, path).map((entry) => entry.proposal.id), press });
    setTagged((count) => count + 1);
    // Quiet, as the rewrite it repeats: the version lands on the page, not in Chat.
    setAsk({ press, line, text: `About this passage in ${chapterLabel}${where}: «${quoted}» ${line}`, subject, quiet: true });
  };
  const showVersion = (id: string | null) => {
    setShownVersion(id);
    if (earlierDraft && id !== null) setReviewingEarlier(`${id}:${record?.version}`);
  };
  const versionControls = passageChange === null || versions.length === 0 || (heldRewrite && versions.length < 2) ? undefined : {
    at: Math.max(0, versionAt),
    count: versions.length,
    max: heldRewrite ? versions.length : MAX_VERSIONS,
    asking: versionWanted,
    ...(versionRefused ? { note: "No other version" } : {}),
    onPrevious: () => showVersion(versions[Math.max(0, versionAt - 1)] ?? null),
    onNext: () => (versionAt < versions.length - 1 ? showVersion(versions[versionAt + 1] ?? null) : !heldRewrite && askVersion()),
  };
  /*
   * Continue, Describe… and Dialogue for… (SPEC-056 R-19, R-26): Arke writes on from the caret.
   * Each is a passage ask anchored on the words before the caret, answered by a change that keeps
   * those words and only adds after them, so it waits on the page like any revision (R-21) and is
   * drawn there as grey text after the caret.
   */
  const [arkePrompt, setArkePrompt] = useState<{ kind: "describe" | "dialogue"; at: { top: number; left: number } } | null>(null);
  const caretContext = (): { paragraph: number; anchor: string; fresh: boolean } | null => {
    const editor = editorRef.current;
    if (editor === null || editor.isDestroyed) return null;
    const { $from } = editor.state.selection;
    // As the file writes it (codex on PR 1808): the words before the caret serialised by the editor's
    // own Markdown, so `**seven bells**` is quoted with its marks and a keep does not drop them.
    const markdownOf = (from: number, to: number): string => {
      const slice = editor.state.doc.cut(from, to);
      return (editor.markdown?.serialize(slice.toJSON()) ?? editor.state.doc.textBetween(from, to, " ")).replace(/\n+$/, "");
    };
    const tail = (text: string) => text.trim().split(/\s+/).filter(Boolean).slice(-16).join(" ").slice(-1_200);
    const blockStart = (index: number) => {
      let at = 0;
      for (let i = 0; i < index; i++) at += editor.state.doc.child(i).nodeSize;
      return at;
    };
    if ($from.parent.isTextblock && $from.parentOffset > 0) {
      const index = $from.index(0);
      const here = markdownOf(blockStart(index) + 1, $from.pos);
      if (here.trim() !== "") return { paragraph: index + 1, anchor: tail(here), fresh: false };
    }
    // Only on an empty line does it go on from the paragraph before, as a new one (codex on PR 1808).
    for (let index = $from.index(0) - 1; index >= 0; index--) {
      const block = editor.state.doc.child(index);
      if (!block.isTextblock || block.textContent.trim() === "") continue;
      const start = blockStart(index);
      return { paragraph: index + 1, anchor: tail(markdownOf(start + 1, start + block.nodeSize - 1)), fresh: true };
    }
    return null;
  };
  const [queuedContinue, setQueuedContinue] = useState<{ kind: "continue" | "describe" | "dialogue" | "draft"; what?: string; at: number } | null>(null);
  const askContinue = (kind: "continue" | "describe" | "dialogue" | "draft", what?: string) => {
    setArkePrompt(null);
    if (locked || asking || stagedDraft !== undefined) return;
    if (kind === "draft" && (saveRefusal !== null || draftConflict || connection !== "open")) {
      setQueuedContinue(null);
      return;
    }
    // The words before the caret must be on disk before they are quoted (codex on PR 1808): the
    // editor holds a keystroke for 400ms and the save follows, so the ask waits for both.
    if (draft !== null || saving || (queuedContinue === null && Date.now() - lastTyped.current < CONTINUE_SETTLE_MS)) {
      // A chapter draft reads the saved manuscript too. Flush the current words, then use the
      // same acknowledgement/typing wait as a caret continuation (codex on PR 2070).
      if (kind === "draft" && draft !== null && (pendingSave.current === null || draft !== savedText.current)) flushSave(draft);
      setQueuedContinue({ kind, ...(what !== undefined ? { what } : {}), at: Date.now() });
      return;
    }
    setQueuedContinue(null);
    if (kind === "draft") {
      const line = what ?? "Draft the rest";
      setAsk({ press: crypto.randomUUID(), line, text: `About ${chapterLabel}: ${line}`, subject: { kind: "chapter", chapterId: chapter.id, intent: "draft" } });
      return;
    }
    const at = caretContext();
    if (at === null) return;
    const request = kind === "continue"
      ? "Continue the chapter from here: write what comes next, about 100 words, in its voice."
      : kind === "describe"
        ? `Describe ${what ?? "this moment"} here: about 80 words, in the chapter's voice.`
        : `Write a few lines of dialogue for ${what ?? "the speaker"} here, in the chapter's voice.`;
    const line = `${request} Make it one passage change: quote «${at.anchor}» exactly and replace it with those same words followed by the new text${at.fresh ? ", starting a new paragraph" : ""}. Change nothing else.`;
    const subject: WorldChatSubject = { kind: "passage", chapterId: chapter.id, paragraph: at.paragraph, text: at.anchor };
    lastRewrites.set(path, { line, subject });
    const press = crypto.randomUUID();
    // The answer is known by this ask, not by its shape (codex on PR 1808).
    awaitedAsks.set(path, { ask: kind, root: null, known: passageRevisions(world.proposals, path).map((entry) => entry.proposal.id), press });
    setAsk({ press, line, text: `About this passage in ${chapterLabel}, paragraph ${at.paragraph}: «${at.anchor}» ${line}`, subject, quiet: true });
  };
  // A queued Continue goes once the words are saved; a minute on, it is let go.
  useEffect(() => {
    if (queuedContinue === null) return;
    if (Date.now() - queuedContinue.at > 60_000 || (queuedContinue.kind === "draft" && (saveRefusal !== null || draftConflict || connection !== "open"))) {
      setQueuedContinue(null);
      return;
    }
    if (draft !== null || saving) return;
    const timer = setTimeout(() => askContinue(queuedContinue.kind, queuedContinue.what), CONTINUE_SETTLE_MS);
    return () => clearTimeout(timer);
  });
  const fixNote = (note: PlacedNote) => {
    if (locked || asking || draft !== null || saving || stagedDraft !== undefined) return;
    const quoted = note.finding.quote.slice(0, 1_200);
    const line = `Fix this: ${note.finding.correction}`;
    const subject: WorldChatSubject = { kind: "passage", chapterId: chapter.id, ...(note.paragraph !== null ? { paragraph: note.paragraph } : {}), text: quoted };
    lastRewrites.set(path, { line, subject });
    const where = note.paragraph !== null ? `, paragraph ${note.paragraph}` : "";
    const press = crypto.randomUUID();
    // Its revision is a rewrite the page asked for, so it can have versions (R-25).
    awaitedAsks.set(path, { ask: "rewrite", root: null, known: passageRevisions(world.proposals, path).map((entry) => entry.proposal.id), press });
    setAsk({ press, line, text: `About this passage in ${chapterLabel}${where}: «${quoted}» ${line}`, subject, quiet: true });
  };
  const promptAt = (): { top: number; left: number } => {
    const editor = editorRef.current, host = manuscriptRef.current;
    if (editor === null || host === null) return { top: 0, left: 0 };
    try {
      const caret = editor.view.coordsAtPos(editor.state.selection.from);
      const frame = host.getBoundingClientRect();
      return { top: caret.bottom - frame.top + 8, left: Math.max(0, Math.min(caret.left - frame.left, frame.width - 320)) };
    } catch {
      return { top: 0, left: 0 };
    }
  };
  const arkeCommands: SlashCommand[] = [
    { id: "arke-continue", label: "Continue", aliases: ["write", "next", "arke"], group: "Arke", run: () => askContinue("continue") },
    { id: "arke-describe", label: "Describe…", aliases: ["describe", "arke"], group: "Arke", run: () => setArkePrompt({ kind: "describe", at: promptAt() }) },
    { id: "arke-dialogue", label: "Dialogue for…", aliases: ["dialogue", "speech", "lines", "arke"], group: "Arke", run: () => setArkePrompt({ kind: "dialogue", at: promptAt() }) },
  ];
  // A continuation waiting (R-26): grey after the caret, Tab keeps it and Esc lets it go.
  // One edit that only adds: the span is widened to whole words, so the insertion is found in the
  // word diff, and placed in the body by the words that stand before it.
  const shownTag = stagedDraft === undefined ? undefined : askTags.get(askTags.get(stagedDraft.staged.proposal.id)?.root ?? stagedDraft.staged.proposal.id) ?? askTags.get(stagedDraft.staged.proposal.id);
  const continueAsk = shownTag !== undefined && shownTag.ask !== "rewrite" ? shownTag.ask : null;
  const continuationAt = ((): { start: number; end: number } | null => {
    if (passageChange === null || editCount !== 1) return null;
    let offset = 0;
    for (const segment of segments) {
      if (segment.kind === "same") {
        offset += segment.text.length;
        continue;
      }
      if (segment.before.trim() !== "" || segment.after.trim() === "") return null;
      const start = passageChange.start + offset, end = start + segment.after.length;
      // Written on is what a Continue, Describe or Dialogue was asked for (codex on PR 1808); words
      // added by any other ask, or in Chat, are an edit ("the seven bells").
      return continueAsk !== null ? { start, end } : null;
    }
    return null;
  })();
  const continuation = continuationAt !== null;
  useEffect(() => {
    if (!continuation || !decidedOnPage) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.("input, textarea, select, [contenteditable='true'], [role='dialog']")) return;
      // Typing over it lets it go, and the editor comes back for the next words (R-26).
      if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && stagedDraft !== undefined && !pending) {
        for (const id of versions.length > 0 ? versions : [stagedDraft.staged.proposal.id]) discardProposal(worldId, id);
        return;
      }
      if (event.key === "Tab" && !event.shiftKey && !pending && !versionWanted) {
        event.preventDefault();
        discardOtherVersions();
        if (accept !== undefined && "onAccept" in accept) accept.onAccept();
      } else if (event.key === "Escape" && stagedDraft !== undefined && !pending) {
        event.preventDefault();
        for (const id of versions.length > 0 ? versions : [stagedDraft.staged.proposal.id]) discardProposal(worldId, id);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  /*
   * Keeping one version is choosing it (R-25): the others are discarded once the kept one has
   * landed, never before, so a refused accept leaves every version standing (codex on PR 1807).
   */
  // Held outside the screen like the accept (codex on PR 1807): leaving the chapter while the kept
  // version lands still lets the others go when it does.
  const [chosenVersion, setChosenVersion] = useState(() => chosenVersions.get(path) ?? null);
  useEffect(() => setChosenVersion(chosenVersions.get(path) ?? null), [path]);
  useEffect(() => {
    if (chosenVersion === null) return;
    if (world.proposals.some((staged) => staged.proposal.id === chosenVersion.kept)) return;
    for (const id of chosenVersion.others) if (world.proposals.some((staged) => staged.proposal.id === id)) discardProposal(worldId, id);
    chosenVersions.delete(path);
    setChosenVersion(null);
  }, [chosenVersion, world.proposals, worldId, path]);
  const discardOtherVersions = () => {
    if (stagedDraft === undefined || versions.length < 2) return;
    const kept = stagedDraft.staged.proposal.id;
    const choice = { kept, others: versions.filter((id) => id !== kept) };
    chosenVersions.set(path, choice);
    setChosenVersion(choice);
  };
  const keepDraft = () => {
    if (stagedDraft === undefined) return;
    const proposal = stagedDraft.staged.proposal;
    const requestId = crypto.randomUUID();
    if (acceptProposal(worldId, proposal.id, undefined, proposal.draftRevision, requestId)) {
      setAccepting({ id: proposal.id, requestId, revision: proposal.draftRevision });
    }
  };
  // Too long for the frame a keep travels in (codex on PR 1232): a span widened to whole words
  // round an unbroken run can outgrow it, and the transport would drop the keep unanswered.
  const keepFits = passageChange !== null && passageChange.before.length <= PASSAGE_SPAN_MAX
    && passageChange.after.length <= PASSAGE_SPAN_MAX && editCount <= PASSAGE_KEPT_MAX;
  const accept = stagedDraft === undefined
    ? undefined
    : passageChange === null
      // A newer draft that took the card while a keep or accept of the passage before it is
      // still held (codex on PR 1232): the same chapter, so its decisions wait for that one.
      ? pending ? { pending, blocked: keeping !== null ? "Keeping…" : "Accepting…" } : undefined
    : !choosing || keptCount === editCount
      ? {
          label: choosing ? `Accept ${editCount} of ${editCount}` : "Accept",
          pending,
          ...(accepting !== null ? { blocked: "Accepting…" } : {}),
          onAccept: (confirmSignature?: string) => {
            const proposal = stagedDraft.staged.proposal;
            const requestId = crypto.randomUUID();
            if (acceptProposal(worldId, proposal.id, confirmSignature, proposal.draftRevision, requestId)) {
              setAccepting({
                id: proposal.id, requestId, revision: proposal.draftRevision,
                ...(confirmSignature !== undefined ? { confirm: confirmSignature } : {}),
              });
            }
          },
        }
      : {
          label: `Accept ${keptCount} of ${editCount}`,
          pending,
          ...(keptCount === 0
            ? { blocked: "Nothing kept" }
            : !keepFits ? { blocked: "Too long to keep in part" } : keeping !== null ? { blocked: "Keeping…" } : {}),
          onAccept: (confirmSignature?: string) => {
            if (!keepFits) return;
            const proposal = stagedDraft.staged.proposal;
            const kept = segments.flatMap((segment) => (segment.kind === "edit" && !refused.has(segment.index) ? [segment.index] : []));
            // Nothing sent is nothing to wait for (codex on PR 1232): the press stays the author's.
            const requestId = crypto.randomUUID();
            if (!updateProposalPassage(worldId, proposal.id, path, passageChange, kept, proposal.draftRevision, requestId)) return;
            const body = stagedDraft.body ?? live;
            const expected = body.slice(0, passageChange.start) + composePassage(segments, new Set(kept)) + body.slice(passageChange.start + passageChange.after.length);
            setKeeping({
              id: proposal.id, revision: proposal.draftRevision, expected, rejoins,
              // The consequences confirmed with this press (codex on PR 1232): the accept after
              // the keep carries them, rather than asking the author to confirm them again.
              ...(confirmSignature !== undefined ? { confirm: confirmSignature } : {}),
              request: { requestId, path, span: { before: passageChange.before, after: passageChange.after }, kept },
            });
          },
        };
  const foot = locked && stagedDraft !== undefined
    ? `Locked while a ${waiting} waits · v${record?.version ?? chapter.version} · ${words.toLocaleString()} words`
    : saveRefusal !== null
      ? `Not saved · ${saveRefusal}`
      : saving
        ? "Saving…"
        : `Saved · v${record?.version ?? chapter.version}${wordsToday > 0 ? ` · +${wordsToday.toLocaleString()} today` : ""}`;

  // Timing (design turn 187): one write a change, answered as the record; the same values from
  // Audio Studio and from the block panel.
  const timingLocked = locked || record === null || connection !== "open" || audiobook.run?.state === "reading";
  const onTiming = (key: string, input: BlockTimingInput) => {
    if (timingLocked) return;
    setAudiobookTiming(worldId, prodId, chapter.file, key, input);
  };
  const selectedBar = audiobook.timing.bars.find((bar) => bar.key === audiobook.selected) ?? null;
  const selectedTimingRow = audiobook.rows.find((row) => row.block.key === audiobook.selected) ?? null;
  const selectedGroup = (() => {
    const held = audiobookRecord.record === "unreadable" ? null : audiobookRecord.record;
    const take = held?.takes[audiobook.selected ?? ""];
    if (take?.grouped === undefined) return null;
    // Numbered as the chapter's requests fall in reading order.
    const requests = [...new Set(audiobook.rows.flatMap((row) => { const grouped = held?.takes[row.block.key]?.grouped; return grouped !== undefined ? [grouped.request] : []; }))];
    return `request ${requests.indexOf(take.grouped.request) + 1}`;
  })();
  // Reactions under the block, and the bed and the sound on it (design turn 187a, 187d).
  const timedRecord = audiobookRecord.record === "unreadable" ? null : audiobookRecord.record;
  const reactors = [{ key: "narrator", name: "Narrator" }, ...timingLanes(audiobook.rows).filter((lane) => lane.id !== "narration").map((lane) => ({ key: lane.id, name: lane.name }))];
  const soundsPanel = selectedTimingRow === null ? null : (
    <>
      <ReactionsPanel
        record={timedRecord}
        timing={audiobook.timing}
        row={selectedTimingRow}
        speakers={reactors}
        locked={timingLocked}
        onReaction={(key, reaction) => !timingLocked && setAudiobookReaction(worldId, prodId, chapter.file, key, reaction)}
      />
      <BedPanel
        worldId={worldId}
        world={world}
        record={timedRecord}
        timing={audiobook.timing}
        rows={audiobook.rows}
        row={selectedTimingRow}
        locked={timingLocked}
        onBed={(key, bed) => !timingLocked && setAudiobookBed(worldId, prodId, chapter.file, key, bed)}
        onSound={(key, sound) => !timingLocked && setAudiobookSound(worldId, prodId, chapter.file, key, sound)}
      />
    </>
  );
  // The block panel's Timing tab (design turn 194g): its timing, then its reactions and bed, then
  // Play with neighbours and Open in Timing — the Timing view, on the same block.
  const timingPanel = timedRecord?.arrangement ? <AudioStudioPassagePanel key={`${worldId}/${prodId}/${chapter.id}`} worldId={worldId} productionId={prodId} chapterId={chapter.id} chapterFile={chapter.file}
    connection={connection} stamp={audiobook.lastRecord?.seq} passageKey={audiobook.selected} locked={timingLocked} onOpen={() => chooseView("timing")} /> : (
    <BlockTimingPanel
      bar={selectedBar}
      timing={audiobook.timing}
      slug={worldSlug}
      onTiming={onTiming}
      onPlayWindow={(from, to) => audiobook.mixPlayer.play(betweenClocks(audiobook.timing, audiobook.mixed, from), betweenClocks(audiobook.timing, audiobook.mixed, to), true)}
      locked={timingLocked}
      grouped={selectedGroup}
      revision={audiobook.lastRecord?.seq}
      onOpenTiming={() => chooseView("timing")}
    >
      {soundsPanel}
    </BlockTimingPanel>
  );

  // The pictures set on blocks (design turn 186c): the margin's chips and the block's Picture.
  const placedPictures = useChapterPictures(world, audiobook.rows, audiobookRecord.record === "unreadable" ? null : audiobookRecord.record);
  // What the margin draws: the pictures set, and — dashed — those Arke proposes until they are accepted (191b).
  const chapterPictures = useMemo(() => ({ ...placedPictures, proposed: illustration.proposed }), [placedPictures, illustration.proposed]);
  const pictureRow = audiobook.rows.find((row) => row.block.key === audiobook.selected) ?? null;
  // The picture the panel is for, inside the block (design turn 237c): a mark pressed, or one
  // `+ Picture` placed and not yet made. Null is the block's own; choosing another block clears it.
  const [markKey, setMarkKey] = useState<string | null>(null);
  const pictureKey = markKey !== null && pictureRow !== null && pictureKeyParts(markKey).block === pictureRow.block.key ? markKey : null;
  // The block panel's tab (design turn 194, rule 12): Picture when the block has a picture or one
  // proposed, Voice otherwise; a tab the author chooses holds from block to block until they leave
  // the view. A mark always opens on Picture.
  const [chosenTab, setChosenTab] = useState<PanelTab | null>(null);
  useEffect(() => setChosenTab(null), [view, chapter.id]);
  const shownPicture = pictureRow === null ? undefined : placedPictures.byKey.get(pictureKey ?? pictureRow.block.key);
  const panelTab: PanelTab = pictureKey !== null ? "picture" : (chosenTab ?? (shownPicture !== undefined || (pictureRow !== null && illustration.proposed.has(pictureRow.block.key)) ? "picture" : "voice"));
  const blockHead = pictureRow === null ? null : blockPanelHead(pictureRow, audiobook.rows, audiobookRecord.record === "unreadable" ? null : audiobookRecord.record, chapter.title, world);
  // A mark's panel is headed by the picture (237c): when it starts, its beat, how long it holds and to when.
  const panelHead = blockHead === null || pictureRow === null || pictureKey === null ? blockHead : (() => {
    const start = shownPicture ?? (() => {
      const sentence = sentenceHashes(pictureRow.block.text).indexOf(pictureKeyParts(pictureKey).sentence ?? "");
      return placedPictures.startOf(audiobook.rows.indexOf(pictureRow), Math.max(0, sentence));
    })();
    // One placed and not yet made holds, once made, to the next picture after it, or the chapter's end.
    const later = [...placedPictures.byKey.values()].map((span) => span.at).filter((at) => at > start.at);
    const until = shownPicture !== undefined ? shownPicture.at + shownPicture.seconds : later.length > 0 ? Math.min(...later) : placedPictures.startOf(audiobook.rows.length, 0).at;
    const sub = [
      ...(pictureRow.beat?.name !== undefined ? [pictureRow.beat.name] : []),
      ...(until > start.at ? [`holds ${Math.round(until - start.at)} s`, `to ${start.estimated ? "~" : ""}${formatRunningTime(until)}`] : []),
    ].join(" · ");
    return { title: `Picture at ${pictureStart(start)}`, sub: sub === "" ? blockHead.sub : sub, flag: null };
  })();
  const panelTakes = pictureRow === null ? 0 : blockTakes(world.artifacts, prodId, chapter.id, pictureRow.block.key, pictureRow.block.shaped === true ? pictureRow.block.text : undefined).length;
  // The block's seams on touch (design turn 198j): Join next and Split under the sheet's head; a
  // fine pointer finds them on the list's lines instead.
  const seamActs = useBlockSeamActs({
    row: coarse || phone ? pictureRow : null,
    rows: audiobook.rows,
    gaps: audiobook.seams.gaps,
    held: audiobook.seams.held,
    onPress: audiobook.seams.press,
  });
  // A block panel opens only after a block is chosen; entering a chapter leaves paid actions put away.
  // The block's panel, beside the blocks or, on a phone, in a sheet (turn 165): one set of props.
  const blockPanel: Parameters<typeof AudiobookSide>[0] = {
    rows: audiobook.rows,
    selected: audiobook.selected,
    record: audiobookRecord.record === "unreadable" ? null : audiobookRecord.record,
    artifacts: world.artifacts,
    slug: worldSlug,
    productionId: prodId,
    chapterId: chapter.id,
    chapterTitle: chapter.title,
    modelOf: audiobook.modelOf,
    onSetDirection: audiobook.setDirection,
    onMarker: audiobook.setMarker,
    onMakeAgain: audiobook.makeAgain,
    onKeepSplit: audiobook.keepSplit,
    reReadPrice: audiobook.reReadPrice,
    refused: audiobook.lastRecord?.refused ?? null,
    answeredRequestId: audiobook.lastRecord?.requestId,
    onUpload: audiobook.uploadTake,
    onRecorded: (speaker, on) => setAudiobookRecorded(worldId, prodId, speaker, on),
    onLines: (speaker, label) => setLinesFor({ speaker, label }),
    capturedSelection: blockSelection,
    inSheet: blockSheet,
    ...(pinChoices !== null ? { choices: pinChoices, onPin: pinBlock } : {}),
    hear: { worldId, chapterFile: chapter.file },
    blockHost: (key) => audiobookColumn.current?.querySelector<HTMLElement>(`[data-block="${key}"] .fy-ab__text`) ?? null,
  };
  // The Arke press ends the Audiobook and Timing toolbars (design turn 194, rule 13), where the
  // folded rail's Ask Arke stood: put away, the dock leaves no strip and the list and the panel run
  // to the window's edge. Below 1100 (rule 15) the press is still in the bar: a tablet's toolbar
  // ends with it, a phone's app bar takes it in the place of the ⋯ menu, which held only Notes
  // (now on the toolbar) and Ask Arke. Timing's narrow dock keeps its floating press.
  const foldedAudiobook = compact && view === "audiobook";
  const toolbarDock = view !== "manuscript" && (!compact || foldedAudiobook);
  // With the app's Chat the press follows the panel itself, and pressing it again puts it away.
  const arkeOn = globalChat ? chatOpen : dock;
  const arkePress = toolbarDock ? (
    <button
      type="button"
      className={cx("fy-ab__ico", arkeOn && "fy-ab__ico--on")}
      aria-label={arkeOn ? "Put Arke away" : "Open Arke"}
      aria-pressed={arkeOn}
      title="Arke"
      onClick={() => (globalChat && chatOpen ? globalChat.close() : setDock(!arkeOn))}
      data-testid="audiobook-arke"
    >
      <Chat size={16} />
    </button>
  ) : null;
  // A performed speaker's row (design turn 200): in Voices, and in the Chapter view's voice card.
  const performerFor = (who: (typeof speakers)[number]) => {
                      const key = who.sheet ?? who.speaker;
                      const sheet = who.sheet === undefined ? undefined : world.sheets.find((candidate) => candidate.id === who.sheet);
                      // The book's own note, else the character's narration (design turn 200, R-166).
                      const own = production.audiobook?.notes?.[key];
                      const narration = sheet !== undefined && sheet.type === "character" && !sheet.retired && sheet.narration?.trim() ? sheet.narration.trim() : undefined;
                      const note = own ?? narration;
                      const model = audiobook.modelOf(audiobook.narrator);
                      const selectedRow = audiobook.rows.find((row) => row.block.key === audiobook.selected);
                      // A speaker's line may sit inside a block of several turns (design turn 190).
                      const holds = (row: (typeof audiobook.rows)[number]) => row.speakerKey === key || (row.speakers ?? []).some((turn) => turn.key === key);
                      const line = selectedRow !== undefined && holds(selectedRow) ? selectedRow : (audiobook.rows.find(holds) ?? null);
                      return (
                        <PerformedSpeaker
                          key={key}
                          worldId={worldId}
                          productionId={prodId}
                          chapterFile={chapter.file}
                          speakerKey={key}
                          name={sheet?.name ?? who.speaker}
                          lines={who.lines}
                          tone={who.sheet === undefined ? "none" : String(speakerColours.get(who.sheet) ?? "none")}
                          {...(note !== undefined ? { note, source: own !== undefined ? "this book" as const : "character" as const } : {})}
                          noteHeld={model === null || performanceNote(note ?? "x", model).mode === "unsupported"}
                          line={line}
                          model={model}
                          slug={worldSlug}
                          focused={performer === key}
                          onFocus={() => setPerformer(key)}
                        />
                      );
  };
  const narratorDialog = (
    <>
              {narratorOpen && (
                <NarratorDialog
                  worldId={worldId}
                  productionId={prodId}
                  narratorLabel={audiobook.narrator.label ?? narratorName}
                  {...(production?.audiobook?.narrator !== undefined ? { bookNarrator: production.audiobook.narrator } : {})}
                  chapter={{ id: chapter.id, ...(production?.audiobook?.chapterNarrators?.[chapter.id] !== undefined ? { own: production.audiobook.chapterNarrators[chapter.id]! } : {}) }}
                  appLabel={narratorName}
                  trial={{ chapterFile: chapter.file, block: audiobook.selected ?? "title" }}
                  slug={worldSlug}
                  data={`${chapter.title} · ${audiobook.rows.length} blocks`}
                  onClose={() => setNarratorOpen(false)}
                />
              )}
    </>
  );
  const bookSection = (
    <>
            <section className="fy-bible__panel">
              <h2 className="fy-bible__paneltitle">The book</h2>
              <p className="fy-bible__empty fy-mono">
                {target === null
                  ? `${bookWords.toLocaleString()} words`
                  : `${bookWords.toLocaleString()} of ${target.toLocaleString()} words`}
              </p>
              {target !== null && (
                <div className="fy-ch__target" role="progressbar" aria-valuemin={0} aria-valuemax={target} aria-valuenow={Math.min(bookWords, target)}>
                  <span style={{ width: `${Math.min(100, Math.round((bookWords / target) * 100))}%` }} />
                </div>
              )}
            </section>

            {/* The style, in one line (turn 128); the cards are on the Overview, where it was settled. */}
    </>
  );
  const continuitySection = (
    <>
            <section className="fy-bible__panel" data-testid="chapter-continuity">
              <h2 className="fy-bible__paneltitle fy-ch__paneltitle--row">
                After this chapter
                <span className="fy-ch__panelpush" />
                {derivingNow ? (
                  <span className="fy-ch__deriving">
                    <span className="fy-mono">deriving…</span>
                    {/* Stop stands where the press stood (codex on PR 907): a slow or mistaken run
                        is the author's to end, and a stop leaves the last record standing. */}
                    <button type="button" className="fy-ch__derive" onClick={() => stopContinuity(worldId, prodId, chapter.file)}>
                      Stop
                    </button>
                  </span>
                ) : (
                  <button type="button" className="fy-ch__derive" disabled={locked || connection !== "open"} onClick={derive}>
                    <RotateCcw size={11} />
                    {continuity === null ? "Derive" : "Derive again"}
                  </button>
                )}
              </h2>
              {continuity === "unreadable" && <div className="fy-ch__moved fy-ch__moved--line">record unreadable · Derive again replaces it</div>}
              {continuityStale && continuityRecord !== null && (
                <div className="fy-ch__moved fy-ch__moved--line">chapter moved · derived against v{continuityRecord.version}</div>
              )}
              {deriveNote !== null && !derivingNow && <div className="fy-ch__moved fy-ch__moved--line">{deriveNote}</div>}
              {/* Not derived is the heading and its Derive press, one line (design turn 192): a
                  panel says nothing until there is something to say. */}
              {continuityRecord === null ? null : continuityRecord.characters.length === 0 ? (
                <p className="fy-bible__empty">Nothing placed yet.</p>
              ) : (
                <ul className="fy-ch__who">
                  {continuityRecord.characters.map((who) => (
                    <li key={who.sheet ?? who.character}>
                      <div className="fy-ch__who-head">
                        <span className="fy-ch__who-name">{named(who)}</span>
                        {who.where !== undefined && (
                          <span className="fy-ch__who-where fy-mono" title={who.placed}>
                            <Pin size={10} />
                            {sheetName(who.where)}
                          </span>
                        )}
                        {!who.present && (
                          <span className="fy-ch__who-where fy-mono" title={who.placed}>
                            gone
                          </span>
                        )}
                        {who.unsure && (
                          <span className="fy-ch__who-where fy-mono" title="the chapter said they moved and could not prove where">
                            place dropped
                          </span>
                        )}
                        {sheetNow(who) && (
                          <span className="fy-ch__who-where fy-mono" title="Derive again to make them a column">
                            has a sheet now
                          </span>
                        )}
                      </div>
                      {who.knows.slice(0, 3).map((line) => (
                        <div key={line} className="fy-ch__line">“{line}”</div>
                      ))}
                      {who.knows.length > 3 && <div className="fy-ch__line fy-ch__line--more">and {who.knows.length - 3} more</div>}
                    </li>
                  ))}
                </ul>
              )}
              {continuityRecord !== null && <p className="fy-ch__stamp fy-mono">{continuityStamp(continuityRecord)}</p>}
            </section>

    </>
  );
  const voicesSection = (
    <>
            <section className="fy-bible__panel" data-testid="chapter-voices">
              <h2 className="fy-bible__paneltitle fy-ch__paneltitle--row">
                Voices
                <span className="fy-ch__panelpush" />
                {/* The chapter's Looks from the rail too (design turn 193, rule 18), so Manuscript reaches them;
                    once the chapter is cast, since an uncast panel is its heading and its press alone (turn 192). */}
                {voicesRecord !== null && (
                  <button type="button" className="fy-ch__derive" disabled={connection !== "open"} onClick={openChapterLooks} data-testid="voices-looks">
                    Looks
                  </button>
                )}
                {castingNow ? (
                  <span className="fy-ch__deriving">
                    <span className="fy-mono">casting…</span>
                    <button type="button" className="fy-ch__derive" onClick={() => stopVoices(worldId, prodId, chapter.file)}>
                      Stop
                    </button>
                  </span>
                ) : toCastCount > 0 && audiobook.castItems.length > 0 ? (
                  // Only edited paragraphs need casting (design turn 198, rule 13): Cast again offers
                  // them beside the chapter, as the Audiobook toolbar's press does.
                  <MenuPress className="fy-ch__derive" testId="voices-cast-again" items={audiobook.castItems} disabled={locked || connection !== "open"} end label={<><RotateCcw size={11} />Cast again</>} />
                ) : (
                  <button type="button" className="fy-ch__derive" disabled={locked || connection !== "open"} onClick={() => castLinesPress()}>
                    <RotateCcw size={11} />
                    {voices === null ? "Cast the lines" : "Cast again"}
                  </button>
                )}
              </h2>
              {voices === "unreadable" && <div className="fy-ch__moved fy-ch__moved--line">record unreadable · Cast again replaces it</div>}
              {voicesMoved && voicesRecord !== null && (
                <div className="fy-ch__moved fy-ch__moved--line">chapter moved · cast against v{voicesRecord.version}</div>
              )}
              {toCastCount > 0 && <div className="fy-ch__moved fy-ch__moved--line">{paragraphsToCast(toCastCount)}</div>}
              {castNote !== null && !castingNow && <div className="fy-ch__moved fy-ch__moved--line">{castNote}</div>}
              {voicesRecord === null ? null : (
                <ul className="fy-ch__who">
                  <li>
                    <div className="fy-ch__who-head">
                      <span className="fy-ch__who-name"><i className="fy-ab__speaker-dot fy-voice--narrator" aria-hidden="true" /><span>Narration</span></span>
                      <button type="button" className="fy-ch__who-where fy-mono fy-ab__narrator-press" onClick={() => setNarratorOpen(true)} data-testid="voices-narrator">
                        {audiobook.narrator.label ?? narratorName} · {production?.audiobook?.chapterNarrators?.[chapter.id] !== undefined ? "this chapter" : production?.audiobook?.narrator !== undefined ? "this book" : "narrator"}
                      </button>
                      <span className="fy-ch__who-count fy-mono">{narrationBlocks} blocks</span>
                    </div>
                  </li>
                  {production?.audiobook?.reading === "performed" &&
                    speakers.map(performerFor)}
                  {production?.audiobook?.reading !== "performed" && speakers.map((who) => {
                    const sheet = who.sheet === undefined ? undefined : world.sheets.find((candidate) => candidate.id === who.sheet);
                    const voice = sheet?.voice;
                    return (
                      <li key={who.sheet ?? who.speaker}>
                        <div className="fy-ch__who-head">
                          <span className="fy-ch__who-name">
                            <i className={`fy-ab__speaker-dot fy-voice--${who.sheet === undefined ? "none" : (speakerColours.get(who.sheet) ?? "none")}`} aria-hidden="true" />
                            <span>{sheet?.name ?? who.speaker}</span>
                          </span>
                          {voice !== undefined && voiceUnavailable(voice) ? (
                            <span className="fy-ch__who-where fy-mono fy-ch__who-where--warn">voice unavailable · narrator</span>
                          ) : voice !== undefined ? (
                            <span className="fy-ch__who-where fy-mono" title={`${voiceDisplayLabel(voice, world)} · ${readerPlace(voice.provider)}`}>{voiceDisplayLabel(voice, world)} · {readerPlace(voice.provider)}</span>
                          ) : who.sheet === undefined ? (
                            <span className="fy-ch__who-where fy-mono fy-ch__who-where--warn">no sheet · narrator</span>
                          ) : (
                            <span className="fy-ch__who-where fy-mono fy-ch__who-where--warn">no voice · narrator</span>
                          )}
                          <span className="fy-ch__who-count fy-mono">{who.lines} line{who.lines === 1 ? "" : "s"}</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              {voicesRecord !== null && (
                <p className="fy-ch__stamp fy-mono">
                  {[
                    `cast · v${voicesRecord.version}`,
                    `${castLinesRead.length} line${castLinesRead.length === 1 ? "" : "s"}`,
                    `${speakers.length} speaker${speakers.length === 1 ? "" : "s"}`,
                    // A drop is said; a clean check is the count alone (design turn 192).
                    ...(voicesRecord.dropped > 0 ? [`${voicesRecord.dropped} line${voicesRecord.dropped === 1 ? "" : "s"} dropped, not in the chapter`] : []),
                    ...(voicesRecord.omitted > 0 ? [`${voicesRecord.omitted} line${voicesRecord.omitted === 1 ? "" : "s"} over the cap`] : []),
                    ...(voiced.ambiguous > 0 ? [`${voiced.ambiguous} ambiguous`] : []),
                    ...((voicesRecord.pins?.length ?? 0) > 0 ? [`${voicesRecord.pins!.length} set by you`] : []),
                    ...(voicesRecord.lost !== undefined ? [`${voicesRecord.lost} correction${voicesRecord.lost === 1 ? "" : "s"} lost`] : []),
                  ].join(" · ")}
                </p>
              )}
              {narratorDialog}
              {quotesToReview.length > 0 && <Button variant="ghost" data-testid="quote-review-press" onClick={() => setQuoteReviewOpen(true)}>{quotesToReview.length} unassigned quote{quotesToReview.length === 1 ? "" : "s"} · Review</Button>}
            </section>

    </>
  );
  const styleSection = (
    <>
            {style !== null && (
              <section className="fy-bible__panel" data-testid="chapter-style">
                <h2 className="fy-bible__paneltitle">Style</h2>
                <p className="fy-ch__style">
                  {[...(style.pov !== undefined ? [style.pov] : []), ...(style.tense !== undefined ? [style.tense] : []), `v${style.version}`].join(" · ")}
                </p>
                <p className="fy-bible__empty fy-mono">settled in Develop</p>
              </section>
            )}

    </>
  );
  const impliesSection = (
    <>
            {/* Implies appears with its first fact (design turn 192; 127b draws it only with items). */}
            {implies.length > 0 && (
            <section className="fy-bible__panel">
              <h2 className="fy-bible__paneltitle">
                Implies <span className="fy-mono">{implies.length}</span>
              </h2>
                <ul className="fy-ch__implies">
                  {implies.map((fact, i) => {
                    // The state lives on the item (codex on turn 127): a reload keeps what was
                    // pressed, and a proposed fact offers no Dismiss — the card is where a
                    // proposal is discarded.
                    const key = fact.id ?? `${i}:${fact.kind}:${fact.what}`;
                    const isProposed = fact.state === "proposed";
                    return (
                      <li key={key}>
                        <span className="fy-mono">{fact.kind}</span>
                        <span className="fy-ch__fact">{fact.what}</span>
                        {isProposed ? (
                          <span className="fy-mono">proposed</span>
                        ) : (
                          <Button
                            variant="ghost"
                            disabled={locked}
                            onClick={() => {
                              // Written first, said second: the state is the record, the line is the ask.
                              plan({ implies: implies.map((other, j) => (j === i ? { ...other, state: "proposed" as const } : other)) });
                              setSay((current) => ({ line: `Propose as ${fact.kind}: ${fact.what}`, seq: (current?.seq ?? 0) + 1 }));
                            }}
                          >
                            Propose
                          </Button>
                        )}
                        {!isProposed && (
                          <button
                            type="button"
                            className="fy-ch__dismiss"
                            aria-label="Dismiss"
                            disabled={locked}
                            onClick={() => {
                              const rest = implies.filter((_, j) => j !== i);
                              plan({ implies: rest.length === 0 ? null : rest });
                            }}
                          >
                            ×
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
            </section>
            )}

    </>
  );
  const drawsSection = (
    <>
            <section className="fy-bible__panel" data-testid="chapter-draws">
              {/* Empty, Draws on is its heading and an Add press, one line (design turn 192,
                  amending 126): Add starts the line in the thread, where draws is changed. */}
              <h2 className="fy-bible__paneltitle fy-ch__paneltitle--row">
                Draws on
                {drawsEmpty && <span className="fy-ch__panelpush" />}
                {drawsEmpty && (
                  <button type="button" className="fy-ch__derive" disabled={locked || asking} onClick={askDraws}>
                    Add
                  </button>
                )}
              </h2>
              {drawsEmpty ? null : (
                <ul className="fy-ch__draws">
                  {draws.sheets.map((slug) => {
                    const sheet = world.sheets.find((s) => s.id === slug);
                    // Each kind has its own screen; a sheet the world no longer holds still links
                    // to where it would be, and says its slug, rather than vanishing from the list.
                    const shelf = sheet?.type === "location" ? "locations" : sheet?.type === "faction" ? "factions" : "cast";
                    return (
                      <li key={`sheet:${slug}`}>
                        <Link className="fy-ch__draw" to={`/w/${encodeURIComponent(worldId)}/${shelf}/${encodeURIComponent(slug)}`}>
                          <span className="fy-mono">{sheet?.type ?? "sheet"}</span>
                          <span className="fy-ch__draw-name">{sheet?.name ?? slug}</span>
                        </Link>
                      </li>
                    );
                  })}
                  {draws.canon.map((id) => {
                    const entry = world.canon.find((c) => c.id === id);
                    return (
                      <li key={`canon:${id}`}>
                        <Link className="fy-ch__draw" to={`/w/${encodeURIComponent(worldId)}/canon/${encodeURIComponent(id)}`}>
                          <span className="fy-mono">{id}</span>
                          <span className="fy-ch__draw-name">{entry?.title ?? id}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

    </>
  );
  const versionsSection = (
    <>
            {/* Earlier versions appears with the first one kept (design turn 192). */}
            {history.length > 0 && (
              <section className="fy-bible__panel">
                <h2 className="fy-bible__paneltitle">Earlier versions</h2>
                <ul className="fy-bible__versions">
                  {history.map((version) => (
                    <li key={version}>
                      <span className="fy-mono">v{version}</span>
                      <Button variant="ghost" disabled={locked} onClick={() => restoreChapter(worldId, prodId, chapter.file, version)}>
                        Restore
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
    </>
  );
  const barArke = phone && foldedAudiobook ? arkePress : null;
  // The writing room (design turn 227, SPEC-056 §1.6): the Manuscript above a phone's width is one
  // bar over the page, the chapter's number and title the top of the document.
  const room = view === "manuscript" && !phone;
  // On a phone the Manuscript is the page under the phone bar (SPEC-056 R-46, 227l): the document's
  // head and the page's own flow, without the old header's chips and view row.
  const phoneRoom = view === "manuscript" && phone;
  const viewNav = (
    <nav className="fy-seg fy-ch__viewrow" aria-label="Chapter view">
      <button type="button" className={cx("fy-seg__item", view === "chapter" && "fy-seg__item--active")} onClick={() => chooseView("chapter")}>
        Chapter
      </button>
      <button type="button" className={cx("fy-seg__item", view === "manuscript" && "fy-seg__item--active")} onClick={() => chooseView("manuscript")}>
        Manuscript
      </button>
      <button type="button" className={cx("fy-seg__item", view === "audiobook" && "fy-seg__item--active")} onClick={() => chooseView("audiobook")}>
        Audiobook
      </button>
      <button type="button" className={cx("fy-seg__item", view === "timing" && "fy-seg__item--active")} onClick={() => chooseView("timing")}>
        Audio Studio
      </button>
    </nav>
  );
  const pageReadControl = paragraphs.length === 0 || stagedDraft !== undefined ? null : voicedRead.reading ? (
    <PageReadControl read={readVoiced} label="Voiced" />
  ) : pageRead.reading ? (
    <PageReadControl read={read} label="Read the chapter" />
  ) : (
    <ReadPress read={read} voiced={voicesRecord !== null ? readVoiced : null} />
  );
  const readControl = view !== "manuscript" || paragraphs.length === 0 || stagedDraft !== undefined ? null : voicedRead.reading ? (
    <PageReadControl read={readVoiced} label="Voiced" />
  ) : pageRead.reading ? (
    <PageReadControl read={read} label="Read the chapter" />
  ) : (
    <ReadPress read={read} voiced={voicesRecord !== null ? readVoiced : null} />
  );
  const dockConversation = (
        <ProductionConversation
          key={`dock:${say?.seq ?? 0}`}
          worldId={worldId}
          productionId={prodId}
          entry={{ kind: "production", productionId: prodId }}
          {...(say === null ? {} : { openWith: say.line })}
          // The selection travels beside the words as well as inside them (codex on turn 128):
          // the coordinator holds a revision that comes back to this chapter, this paragraph
          // and these words, whatever the model retold.
          subject={dockSubject}
          dock={{
            title: dockTitle,
            subject: `${chapter.title} · ${production.meta.title}`,
            conversationFirst: true,
            onPutAway: () => setDock(false),
            ...(ask !== null ? { ask } : {}),
            onAsk: setAsk,
            // The first prompt follows the plan (turn 127): a synopsis with no prose is drafted
            // from; a chapter with prose is continued. While a passage is selected the prompts
            // are a revision's (turn 128), and the passage is the subject.
            // Holding against the style is a reply and nothing else: the send says so, and the
            // coordinator refuses any action the turn comes back with.
            // Under a derived chapter the prompts are questions the record can answer (turn 129);
            // under a stale one, the press that reads again and a question the prose answers.
            // In the Audiobook view the prompts are the reading's (turn 146, SPEC-047 R-31):
            // the direction, again once one stands, and two questions the blocks answer.
            // A question is asked for its answer and nothing else (issue 1295): sent as an open
            // ask, a 12B model answered "What does this chapter draw on?" with an invented action,
            // and the whole reply was rejected twice.
            prompts: view === "audiobook"
              ? [{ label: directionStands ? "Direct again" : "Direct this chapter", press: audiobook.directPress }, question("Who reads this chapter?"), question("Which blocks are stale?")]
              : passage !== null
              // Held against the style only when there is one (codex on PR 1232), as the menu does.
              ? [TIGHTEN.line, { label: (style !== null ? HOLD_TO_STYLE : passageAction("critique")!).line, replyOnly: true }]
              : voicesRecord !== null && voicesStale
                ? [toCastCount > 0 ? { label: `Cast ${toCastCount} paragraph${toCastCount === 1 ? "" : "s"}`, press: () => castLinesPress("changed") } : { label: "Cast again", press: () => castLinesPress() }, question("Who speaks in this chapter?")]
                : voicesRecord !== null && speakers.length > 0 && !(continuityRecord !== null && continuityStale)
                  ? [question("Who speaks in this chapter?"), question(`Which lines are ${speakers[0]!.sheet !== undefined ? sheetNameOf(speakers[0]!.sheet) : speakers[0]!.speaker}’s?`)]
              : continuityRecord !== null && continuityStale
                ? [{ label: "Derive again", press: derive }, question("Who is in this chapter?")]
                : continuityRecord !== null && placedFirst !== undefined
                  ? [question(`What does ${named(placedFirst)} learn here?`), question(`Where is ${named(placedSecond ?? placedFirst)} now?`)]
                  : live.trim() === ""
                    // A chapter with no words starts from its plan, its opening, or the plan itself (SPEC-056 R-34).
                    ? [...(chapter.synopsis?.trim() ? [draftPrompt("Draft from the synopsis")] : []), draftPrompt("Draft the opening"), "Plan the beats"]
                    : [draftPrompt(firstPrompt(live, chapter.synopsis)), style !== null ? { label: "Hold this against the style", replyOnly: true } : question("What does this chapter draw on?")],
            // The thread is the production's own (no new entry context, turn 126): the chapter
            // the dock names has to be in the words themselves or the studio never hears it.
            subjectPrefix: dockPrefix,
            about: chapterLabel,
            // A line a menu press started is about the passage it was pressed on, and the dock
            // says that one, not whatever is selected now (codex on PR 1232).
            ...(shownSubject.kind === "passage"
              ? { subjectLine: shownSubject.paragraph !== undefined ? `${called} · paragraph ${shownSubject.paragraph}` : `about this passage · ${countWords(shownSubject.text).toLocaleString()} words` }
              : nameAsk !== null ? { subjectLine: `about ${nameAsk}` } : { subjectLine: called }),
          }}
          openingNote="opening…"
          emptyLine={live.trim() === "" ? `Let’s write ${called}` : `Nothing written with Arke for ${called} yet.`}
          // A chapter with no words yet is written with Arke, not asked about (227u).
          placeholder={emptyChapter ? `Write ${called} with Arke…` : `Ask about ${called}`}
          {...(stagedDraft === undefined && view === "audiobook" && audiobook.directionRun !== undefined
            ? { side: <DirectionCard run={audiobook.directionRun} chapterOrder={chapter.order} blocks={audiobook.rows.length} onAccept={audiobook.accept} onDiscard={audiobook.discard} /> }
            : stagedDraft === undefined && view === "audiobook" && illustration.run !== undefined
            ? {
                side: (
                  <IllustrationStatus
                    run={illustration.run}
                    onReview={illustrationSheet.show}
                    onStop={illustration.stop}
                    onDiscard={illustration.discard}
                    onRetry={illustration.press}
                    disabled={connection !== "open"}
                  />
                ),
              }
            // A draft Arke raised has its card in this thread, and its words on the page beside it.
            : stagedDraft === undefined || compact && passageChange !== null || (thread?.actions ?? []).some((action) => action.status === "pending" && action.authority.id === stagedDraft.staged.proposal.id)
            ? { pointsEmpty: "Nothing understood yet. As you talk, what Arke takes from the chapter appears here." }
            : {
                side: (
                  <StagedDecision
                    worldId={worldId}
                    subject={chapterLabel}
                    staged={stagedDraft.staged}
                    {...(accept !== undefined ? { accept } : {})}
                    items={[
                      passageChange !== null
                        ? {
                            label: `${chapterLabel} · passage`,
                            meta: `${countWords(passageChange.before).toLocaleString()} → ${countWords(passageChange.after).toLocaleString()} words`,
                          }
                        : {
                            label: `${chapterLabel} · draft`,
                            meta: stagedDraft.body !== null ? `${countWords(stagedDraft.body).toLocaleString()} words` : "draft",
                          },
                    ]}
                  />
                ),
              })}
        />
  );
  const reviewControl = <ChapterReviewControl worldId={worldId} productionId={prodId} chapterId={chapter.id} slug={worldSlug} held={locked || saving || draft !== null || stagedDraft !== undefined || saveRefusal !== null} />;
  // The Chapter view (design turn 227, SPEC-056 §1.11).
  const [castOpen, setCastOpen] = useState<string | null>(null);
  const pictureFiles = [...placedPictures.byKey.entries()];
  const heroFile = chapter.picture ?? pictureFiles[0]?.[1].file ?? null;
  const portraitOf = (sheetId: string | undefined): string | null => {
    if (sheetId === undefined) return null;
    const kit = world.referenceKits.find((candidate) => candidate.sheetId === sheetId);
    const photo = kit ? mainPhotoFor(kit) : null;
    return photo ? mediaUrl(worldSlug, `references/${sheetId}/${photo.file}`) : null;
  };
  const castCards: CastCard[] = voicesRecord === null ? [] : [
    { key: "narrator", name: audiobook.narrator.label ?? narratorName, line: `Narrator · ${narrationBlocks} blocks`, picture: null, narrator: true },
    ...speakers.map((who) => {
      const sheet = who.sheet === undefined ? undefined : world.sheets.find((candidate) => candidate.id === who.sheet);
      const voice = sheet?.voice;
      return {
        key: who.sheet ?? who.speaker,
        name: sheet?.name ?? who.speaker,
        line: `${who.lines} line${who.lines === 1 ? "" : "s"}${voice !== undefined ? ` · ${voiceDisplayLabel(voice, world)}` : ""}`,
        picture: portraitOf(who.sheet),
      };
    }),
  ];
  const openCast = castOpen === null ? null : speakers.find((who) => (who.sheet ?? who.speaker) === castOpen) ?? null;
  const voiceCard = openCast === null ? null : (
    <div className="fy-chov__voice" role="dialog" aria-label={castCards.find((card) => card.key === castOpen)?.name ?? "Voice"}>
      <button type="button" className="fy-chov__voice-x" aria-label="Close voice" onClick={() => setCastOpen(null)}><X size={14} /></button>
      {production?.audiobook?.reading === "performed" ? (
        <ul className="fy-ch__who">{performerFor(openCast)}</ul>
      ) : (
        <p className="fy-chov__voice-line">{castCards.find((card) => card.key === castOpen)?.line}</p>
      )}
      {openCast.sheet !== undefined && <Link className="fy-chov__voice-open" to={`/w/${encodeURIComponent(worldId)}/cast/${encodeURIComponent(openCast.sheet)}`}>Open character</Link>}
    </div>
  );
  const goChapter = (id: string) => navigate(`/w/${worldId}/p/${prodId}/story/chapters/${encodeURIComponent(id)}?view=chapter`);
  // Linked names and `@` (SPEC-056 R-15 – R-18): the world's characters and places, and this
  // book's guests, as the prose names them.
  const nameSheets = world.sheets.filter(
    (sheet) => !sheet.retired && sheet.type !== "faction" && (sheet.production === undefined || sheet.production === prodId),
  );
  const linkedNames: LinkedName[] = nameSheets.map((sheet) => ({
    id: sheet.id,
    kind: sheet.type === "character" ? "character" : "place",
    names: sheet.type === "character" ? proseNames(sheet) : [sheet.name],
    colour: sheet.type === "character" ? (speakerColours.get(sheet.id) ?? null) : null,
  }));
  const hereIds = new Set(speakers.flatMap((who) => (who.sheet !== undefined ? [who.sheet] : [])));
  if (chapter.pov !== undefined) hereIds.add(chapter.pov);
  const linesHere = (id: string) => speakers.find((who) => who.sheet === id)?.lines ?? 0;
  const mentions: Mention[] = nameSheets.map((sheet) => ({
    id: sheet.id,
    name: sheet.name,
    // The short name where the sheet has one written (R-18); a default one is a guess.
    insert: sheet.type === "character" && sheet.shortName?.trim() ? sheet.shortName.trim() : sheet.name,
    group: sheet.type !== "character" ? "Places" : hereIds.has(sheet.id) ? "In this chapter" : "Characters",
    face: sheet.type === "character" ? portraitOf(sheet.id) : null,
    sub: sheet.type !== "character" ? "Place" : linesHere(sheet.id) > 0 ? `${linesHere(sheet.id)} line${linesHere(sheet.id) === 1 ? "" : "s"} here` : (sheet.role ?? ""),
  }));
  // The chapters each character speaks in, from the book's cast stamps: the card's first and last seen.
  // Counted by chapter, not by label: two chapters can share a title ("Interlude"), and the card
  // counts appearances by this list's length.
  const appearances = new Map<string, string[]>();
  const lastOrder = new Map<string, number>();
  for (const each of [...production.chapters].filter((c) => c.retired !== true).sort((a, b) => a.order - b.order)) {
    const stamp = each.voices;
    if (stamp === undefined || "unreadable" in stamp) continue;
    const name = chapterCalled(production.chapters, each);
    for (const who of stamp.speakers) {
      if (who.sheet === undefined || lastOrder.get(who.sheet) === each.order) continue;
      lastOrder.set(who.sheet, each.order);
      appearances.set(who.sheet, [...(appearances.get(who.sheet) ?? []), name]);
    }
  }
  const [nameHit, setNameHit] = useState<{ ids: string[]; text: string; rect: DOMRect } | null>(null);
  const nameClose = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdName = useCallback(() => {
    if (nameClose.current) clearTimeout(nameClose.current);
    nameClose.current = null;
  }, []);
  // A moment's grace, so the pointer can cross from the name to its card.
  const leaveName = useCallback(() => {
    holdName();
    nameClose.current = setTimeout(() => setNameHit(null), 250);
  }, [holdName]);
  const closeName = useCallback(() => {
    holdName();
    setNameHit(null);
  }, [holdName]);
  useEffect(() => closeName, [closeName]);
  useEffect(() => closeName(), [view, chapter.id, closeName]);
  const onName = useCallback((hit: { ids: string[]; text: string; rect: DOMRect } | null) => {
    if (hit === null) leaveName();
    else {
      holdName();
      setNameHit(hit);
    }
  }, [holdName, leaveName]);
  const cardSheets: NameCardSheet[] = nameHit === null ? [] : nameHit.ids.flatMap((id): NameCardSheet[] => {
    const sheet = world.sheets.find((candidate) => candidate.id === id);
    if (sheet === undefined) return [];
    const at = encodeURIComponent(worldId), sid = encodeURIComponent(id);
    if (sheet.type !== "character") {
      return [{ id, kind: "place" as const, name: sheet.name, face: null, open: `/w/${at}/locations/${sid}` }];
    }
    return [{
      id,
      kind: "character" as const,
      name: sheet.name,
      ...(sheet.role !== undefined ? { role: sheet.role } : {}),
      face: portraitOf(id),
      linesHere: speakers.find((who) => who.sheet === id)?.lines ?? 0,
      chapters: appearances.get(id) ?? [],
      book: activeChapters.length,
      ...(sheet.voice !== undefined ? { voice: voiceDisplayLabel(sheet.voice, world) } : {}),
      ...(designatedVoiceSample(world.referenceKits.find((kit) => kit.sheetId === id) ?? null) !== null ? { sample: true } : {}),
      voicePage: `/w/${at}/cast/${sid}/voice?book=${encodeURIComponent(prodId)}`,
      open: `/w/${at}/cast/${sid}`,
    }];
  });
  // The writing room's own controls (SPEC-056 R-7, R-12): Focus, Find, and the names' switch.
  const book = `${worldId}/${prodId}`;
  const [namesOn, setNamesOnState] = useState(() => namesRemembered(book));
  useEffect(() => setNamesOnState(namesRemembered(book)), [book]);
  const setNamesOn = (on: boolean) => {
    setNamesOnState(on);
    rememberNames(book, on);
    if (!on) closeName();
  };
  /*
   * A finished review's notes in the margin (SPEC-056 R-29 – R-31, D-8): read with the chapter, shown
   * when it finished, toggled from ⋯. The full report stays the Chapter view's Review.
   */
  const [submittingTell, setSubmittingTell] = useState<string | null>(null);
  const tellRequest = useRef<{ requestId: string; passageId: string } | null>(null);
  const [tellError, setTellError] = useState<{ id: string; message: string } | null>(null);
  useEffect(() => {
    setReview(null);
    setRewriteSubmission(null); rewriteRequest.current = null;
    setSubmittingTell(null); setTellError(null); tellRequest.current = null;
    return subscribeChapterReview((event) => {
      if (event.worldId !== worldId || event.productionId !== prodId || event.chapterId !== chapter.id) return;
      const rewriting = rewriteRequest.current;
      if (rewriting && (event.requestId === rewriting.requestId || event.review?.passageRewrites?.[rewriting.id]?.some(a => a.requestId === rewriting.requestId))) {
        if (event.error) setTellError({ id: rewriting.id, message: event.error });
        setRewriteSubmission(null); rewriteRequest.current = null;
      }
      const pending = tellRequest.current;
      if (pending && (event.requestId === pending.requestId || event.review?.passageChecks?.[pending.passageId]?.task.id.endsWith(pending.requestId))) {
        if (event.error) setTellError({ id: pending.passageId, message: event.error });
        setSubmittingTell(null); tellRequest.current = null;
      }
      if (event.error) return;
      setReview((was) => acceptChapterReviewUpdate(was, event.review));
    });
  }, [worldId, prodId, chapter.id]);
  useEffect(() => {
    const pending = tellRequest.current;
    if (connection === "open") return;
    const rewriting = rewriteRequest.current;
    if (pending) {
      setTellError({ id: pending.passageId, message: "Connection lost. Reconnect to see whether the check ran." });
      setSubmittingTell(null); tellRequest.current = null;
    }
    if (rewriting) {
      setTellError({ id: rewriting.id, message: "Connection lost. Reconnect to see whether the rewrite ran." });
      setRewriteSubmission(null); rewriteRequest.current = null;
    }
  }, [connection]);
  const manuscriptShown = view === "manuscript";
  const savedHash = record?.hash ?? null;
  useEffect(() => {
    if (connection === "open" && manuscriptShown) requestChapterReview("chapter-review-read", worldId, prodId, chapter.id);
  }, [connection, manuscriptShown, worldId, prodId, chapter.id, savedHash]);
  const [notesOn, setNotesOn] = useState(true);
  const reviewDone = review !== null && (review.status === "complete" || review.status === "partial");
  // A new review's notes are shown when it finishes, though the last one's were put away (D-8,
  // codex on PR 1810).
  const finishedReview = reviewDone ? `${review.id}:${review.requestId}` : null;
  useEffect(() => {
    if (finishedReview !== null) setNotesOn(true);
  }, [finishedReview]);
  const reviewPlaced = useMemo(
    () => (reviewDone ? placeReviewNotes(live, review.findings) : { placed: [] as PlacedNote[], lost: [] as ReviewFinding[] }),
    [reviewDone, review, live],
  );
  const tellReview = notesOn && richMode && (!stagedDraft || heldRewrite) && reviewDone && review.tells ? review : null;
  const hasReviewNotes = !!(reviewDone && review.tells) || reviewPlaced.placed.length + reviewPlaced.lost.length > 0;
  const [tellId, setTellId] = useState<string | null>(null);
  const [tellKind, setTellKind] = useState<TellKind | null>(null);
  const [tellSheet, setTellSheet] = useState(false);
  useEffect(() => { setTellId(null); setTellKind(null); setTellSheet(false); }, [finishedReview, chapter.id]);
  const tellPassages = tellReview?.tells?.passages;
  const currentTell = tellPassages?.find(passage => passage.id === (heldRewrite?.passageId ?? tellId)) ?? tellPassages?.[0];
  const originalTellBody = tellReview?.body, originalReading = tellReview?.tells;
  const tellRanges = useMemo(() => originalReading && originalTellBody !== undefined ? tellPassageRanges(originalTellBody, originalReading) : null,
    [originalReading, originalTellBody]);
  const openedVersion = record?.version ?? 0;
  const manuscriptViews = useMemo(() => {
    if (!tellReview || !tellRanges) return null;
    const views = manuscriptPassageViews(tellReview, text, tellRanges);
    return { views, accepted: applyKeptRewrites(tellReview, views, openedVersion, text) };
  }, [tellReview, text, tellRanges, openedVersion]);
  const tellViews = manuscriptViews?.views ?? null;
  const tellStripView = useMemo(() => tellReview && tellRanges && tellViews ? manuscriptTellStrip(tellReview, text, tellRanges, tellViews) : null,
    [tellReview, text, tellRanges, tellViews]);
  const tellMarks = useMemo(() => tellReview && tellViews && tellStripView ? manuscriptTellMarks(tellReview, text, currentTell?.id ?? null, tellKind,
    tellViews, tellStripView.historical ? [] : tellStripView.bars.map(bar => bar.start)) : null, [tellReview, text, currentTell, tellKind, tellViews, tellStripView]);
  const notesShown = notesOn && richMode && (tellReview !== null || (!stagedDraft && (reviewPlaced.placed.length > 0 || reviewPlaced.lost.length > 0)));
  const pickTell = (id: string, selected: TellKind | null, scroll: boolean) => {
    setTellId(id); setTellKind(selected);
    if (phoneRoom) setTellSheet(true);
    if (scroll) Array.from(manuscriptRef.current?.querySelectorAll<HTMLElement>(".fy-tell-number") ?? [])
      .find(number => number.dataset.tellPassage === id)?.scrollIntoView?.({ block: "center" });
  };
  const openTellMark = (target: EventTarget | null): boolean => {
    if (!tellPassages?.length) return false;
    const element = target instanceof HTMLElement ? target.closest<HTMLElement>("[data-tell-passage]") : null;
    const id = element?.dataset.tellPassage;
    if (!id || !tellPassages?.some(passage => passage.id === id)) return false;
    const selected = TELL_KINDS.find(k => element?.dataset.tellKind === k);
    pickTell(id, selected ?? null, false); return true;
  };
  const decisionHeld = locked || connection !== "open" || review?.stale === true || draft !== null || saving;
  const activeTellView = currentTell && tellViews?.get(currentTell.id);
  const tellDecision = activeTellView?.decision;
  const activeCheck = Array.from(tellViews ?? []).find(([, view]) => view.busy);
  const savedForTell = connection === "open" && draft === null && !saving && !saveRefusal && !!record && !submittingTell && !activeCheck && !busyRewrite && !rewriteSubmission;
  const canCheckTell = !locked && savedForTell;
  const attempts = currentTell && tellReview?.passageRewrites?.[currentTell.id];
  const latestAttempt = attempts?.at(-1);
  const keptAttempt = currentTell && manuscriptViews?.accepted.get(currentTell.id);
  const canRewrite = savedForTell && !pending && (!stagedDraft || (!!heldRewrite && !earlierDraft && heldRewrite.attempt.baseHash === savedHash))
    && (attempts?.length ?? 0) < 3 && (activeTellView?.state === "original" || activeTellView?.state === "crowded");
  const startRewrite = () => {
    if (!canRewrite || !currentTell || !tellReview || !savedHash || rewriteRequest.current) return;
    const requestId = rewriteChapterPassage(worldId, prodId, chapter.id, tellReview.id, currentTell.id, savedHash, tellKind ?? heldRewrite?.attempt.tellKind);
    if (!requestId) { setTellError({ id: currentTell.id, message: "Not connected." }); return; }
    const request = { id: currentTell.id, requestId };
    rewriteRequest.current = request; setRewriteSubmission(request); setTellError(null);
  };
  const stopRewrite = () => { requestChapterReview("chapter-review-cancel", worldId, prodId, chapter.id); };
  const retryHeld = { disabled: !canRewrite, onPress: startRewrite };
  const rewriteEvidence = rewriteAttempt && rewriteEvidenceLabel(rewriteAttempt, scoredBody);
  // A crowded accepted reading has live marks and the regular note's decisions and retry.
  const acceptedSummary = keptAttempt?.stillCrowded && activeTellView?.checkedReading ? undefined : keptAttempt;
  const result = busyRewrite && attempts?.includes(busyRewrite) ? busyRewrite : rewriteAttempt ?? acceptedSummary;
  const rewriting = !!currentTell && rewriteSubmission?.id === currentTell.id;
  const startCheck = () => {
    if (!canCheckTell || !currentTell || !tellReview || !activeTellView?.range || !savedHash || tellRequest.current) return;
    setTellError(null);
    const requestId = recheckChapterPassage(worldId, prodId, chapter.id, tellReview.id, currentTell.id, savedHash);
    if (!requestId) { setTellError({ id: currentTell.id, message: "Not connected." }); return; }
    tellRequest.current = { requestId, passageId: currentTell.id }; setSubmittingTell(currentTell.id);
  };
  const rewriteStatus = result ? <><RewriteResult attempt={result} matches={result === rewriteAttempt ? scoredBody : result === keptAttempt}
    {...(connection === "open" && result === busyRewrite ? { onStop: stopRewrite } : {})} />
    {result === keptAttempt && (result.checkError || result.stillCrowded) && activeTellView?.range &&
      <Button disabled={!canCheckTell} onClick={startCheck}>Check again</Button>}</>
    : rewriting ? <p role="status">Starting rewrite…</p> : undefined;
  const openTellCount = Array.from(tellViews?.values() ?? []).filter(view => !view.decision && view.state !== "cleared").length;
  const tellNote = tellReview?.tells && <ChapterTellNote reading={tellStripView ? { ...tellReview.tells, strip: tellStripView.bars } : tellReview.tells} current={currentTell?.id ?? null} kind={tellKind}
    rewrite={{ onPress: startRewrite, disabled: !canRewrite }} rewriteStatus={rewriteStatus}
    {...(activeTellView ? { view: activeTellView } : {})} historicalStrip={!!tellStripView?.historical}
    waiting={!!currentTell && submittingTell === currentTell.id} canCheck={canCheckTell} needsSave={draft !== null || saving || !!saveRefusal}
    {...(tellError && tellError.id === currentTell?.id ? { error: tellError.message } :
      latestAttempt && ["failed","cancelled"].includes(latestAttempt.state) && latestAttempt.detail ? { error: latestAttempt.detail } : {})}
    onCheck={startCheck}
    {...(connection === "open" && activeCheck ? { onStop: () => { requestChapterReview("chapter-review-cancel", worldId, prodId, chapter.id); } } : {})}
    {...(tellDecision ? { decision: tellDecision } : {})}
    changed={currentTell ? !tellMarks?.passages.some(passage => passage.id === currentTell.id) : tellReview.body !== live}
    disabled={!canCheckTell || !activeTellView?.range} onPick={id => pickTell(id, null, true)} onKind={setTellKind}
    {...(tellMarks?.bars.length ? { onJump: (start: number) => {
      const anchor = manuscriptRef.current?.querySelector<HTMLElement>(`[data-tell-stretch="${start}"]`);
      anchor?.scrollIntoView?.({ block: "center" });
      if (anchor && phoneRoom) setTellSheet(false);
    } } : {})}
    onDecide={decision => { if (currentTell && canCheckTell && activeTellView?.range) decideChapterReview(worldId, prodId, chapter.id, tellReview.id, currentTell.id, decision); }} />;
  const [currentNote, setCurrentNote] = useState<number | null>(null);
  const noteOpen = currentNote !== null && reviewPlaced.placed.some((note) => note.n === currentNote) ? currentNote : (reviewPlaced.placed[0]?.n ?? null);
  const decideNote = (finding: ReviewFinding, decision: "intentional" | "dismissed") => {
    if (review === null) return;
    if (!decideChapterReview(worldId, prodId, chapter.id, review.id, finding.id, decision)) return;
    // Said at once; the review's own update follows.
    setReview((was) => (was === null ? was : { ...was, findings: was.findings.map((each) => (each.id === finding.id ? { ...each, decision } : each)) }));
  };
  // The margins (R-14, D-5): off until turned on, remembered per book.
  const [margins, setMarginsState] = useState<ChapterMargins>(() => marginsRemembered(book));
  useEffect(() => setMarginsState(marginsRemembered(book)), [book]);
  const setMargins = (next: ChapterMargins) => {
    setMarginsState(next);
    rememberMargins(book, next);
  };
  const marginItems: MarginItem[] = [];
  if (margins.faces) {
    // A face for each spoken paragraph, its first name on the first of a run (R-14).
    // The voiced blocks are in reading order, so a pinned line is not taken after a later derived one.
    const firstSpeaker = new Map<number, { sheet?: string; speaker: string }>();
    for (const block of voiced.blocks) if (block.speaker !== undefined && !firstSpeaker.has(block.paragraph)) firstSpeaker.set(block.paragraph, { speaker: block.speaker, ...(block.sheet !== undefined ? { sheet: block.sheet } : {}) });
    const proseParagraphs = chapterParagraphs(live);
    let previous: string | null = null;
    for (const paragraph of [...firstSpeaker.keys()].sort((a, b) => a - b)) {
      const who = firstSpeaker.get(paragraph)!;
      const key = who.sheet ?? who.speaker;
      const sheet = who.sheet === undefined ? undefined : world.sheets.find((candidate) => candidate.id === who.sheet);
      const name = sheet?.name ?? who.speaker;
      const runStarts = previous !== key || !firstSpeaker.has(paragraph - 1);
      marginItems.push({ paragraph, anchor: proseParagraphs[paragraph] ?? "", kind: "face", src: portraitOf(who.sheet), title: name, ...(runStarts ? { label: sheet !== undefined ? shortNameOf(sheet) : defaultShortName(who.speaker) } : {}) });
      previous = key;
    }
  }
  if (margins.pictures) {
    // Every passage picture beside the paragraph its block begins (block keys are `p<paragraph>.<n>`).
    const proseParagraphs = chapterParagraphs(live);
    for (const [key, picture] of placedPictures.byKey) {
      const paragraph = Number(/^p(\d+)\./.exec(key)?.[1] ?? Number.NaN);
      if (!Number.isInteger(paragraph)) continue;
      marginItems.push({ paragraph, anchor: proseParagraphs[paragraph] ?? "", kind: "picture", src: mediaUrl(worldSlug, picture.file), title: "Passage picture" });
    }
  }
  // The names in this chapter, in the order they first appear: ⋯'s keyboard way to them (R-54).
  // Read off the page's own linked names, so a name in code (never linked) is not offered, and a name
  // typed and not yet saved is (codex on PR 1803).
  const [linkedHere, setLinkedHere] = useState<string[]>([]);
  useEffect(() => {
    const order: string[] = [];
    for (const element of manuscriptRef.current?.querySelectorAll<HTMLElement>(".fy-ln") ?? []) {
      for (const id of (element.dataset.names ?? "").split(" ")) if (id !== "" && !order.includes(id)) order.push(id);
    }
    setLinkedHere((was) => (was.join(" ") === order.join(" ") ? was : order));
  });
  const namesHere = linkedHere.flatMap((id) => {
    const sheet = world.sheets.find((candidate) => candidate.id === id);
    return sheet === undefined ? [] : [{ id, name: sheet.name }];
  });
  const showName = (id: string) => {
    const element = manuscriptRef.current?.querySelector<HTMLElement>(`.fy-ln[data-names~="${CSS.escape(id)}"]`);
    if (!element) return;
    element.scrollIntoView?.({ block: "center" });
    holdName();
    setNameHit({ ids: (element.dataset.names ?? id).split(" "), text: element.textContent ?? "", rect: element.getBoundingClientRect() });
  };
  const [find, setFind] = useState<FindState | null>(null);
  const [found, setFound] = useState({ count: 0, current: -1 });
  const [findOpened, setFindOpened] = useState(0);
  // Find is the rich editor's: the Markdown source has nothing to mark.
  useEffect(() => setFind(null), [chapter.id, view, richMode]);
  const openFind = useCallback(() => {
    setFind((open) => open ?? { query: "", index: 0 });
    setFindOpened((count) => count + 1);
  }, []);
  // Closed, the author is back where they were writing.
  const closeFind = useCallback(() => {
    setFind(null);
    manuscriptRef.current?.querySelector<HTMLElement>(".fy-rme__doc")?.focus();
  }, []);
  // Compare versions (R-13): the page's place, until Close.
  const [comparing, setComparing] = useState(false);
  useEffect(() => setComparing(false), [chapter.id, view]);
  const readVersion = useCallback((version: number) => readChapterVersion(worldId, prodId, chapter.file, version), [worldId, prodId, chapter.file]);
  const [focus, setFocus] = useState(false);
  const focusRef = useRef(false);
  focusRef.current = focus;
  const focusScroll = useRef<number | null>(null);
  const enterFocus = useCallback(() => {
    focusScroll.current = chapterCentre.current?.scrollTop ?? null;
    setFocus(true);
  }, []);
  const leaveFocus = useCallback(() => setFocus(false), []);
  // A phone has no room and no bar to leave Focus from, so a window narrowed to one leaves it.
  useEffect(() => setFocus(false), [chapter.id, view, phone]);
  useEffect(() => {
    if (!focus) return;
    // The chrome sits under the page and is out of reach of the keyboard as well as the pointer.
    // The page's own covered controls too: the bar, the Brief and the panels (codex on PR 1801).
    const chrome = [...document.querySelectorAll(".fy-prodrail, .fy-titlebar, .fy-global-chat, .fy-sw__rail, [data-screen='chapter'] :is(.fy-ch__wbar, .fy-ch__panels, .fy-sw__head)")];
    for (const element of chrome) element.setAttribute("inert", "");
    // On the desktop the window goes full screen; a browser hides the app's chrome only (R-12).
    const desktop = window.arke !== undefined;
    if (desktop && document.fullscreenElement === null) void document.documentElement.requestFullscreen?.().catch(() => {});
    // Leaving the window's full screen another way (the system's own key) leaves Focus too.
    const onFull = () => {
      if (document.fullscreenElement === null) setFocus(false);
    };
    if (desktop) document.addEventListener("fullscreenchange", onFull);
    // The caret back into the page (the source's textarea when that is what is writing), and its
    // line to the middle: the caret itself, not its paragraph, which can be taller than the window.
    const page = manuscriptRef.current;
    page?.querySelector<HTMLElement>(".fy-rme__doc, .fy-ch__source")?.focus();
    const caret = window.getSelection?.()?.rangeCount ? window.getSelection()!.getRangeAt(0).getBoundingClientRect?.() : undefined;
    if (caret !== undefined && caret.height > 0) holdCaret({ top: caret.top, bottom: caret.bottom });
    else page?.querySelector<HTMLElement>(".fy-rme__here")?.scrollIntoView?.({ block: "center" });
    return () => {
      for (const element of chrome) element.removeAttribute("inert");
      if (desktop) {
        document.removeEventListener("fullscreenchange", onFull);
        if (document.fullscreenElement !== null) void document.exitFullscreen?.().catch(() => {});
      }
    };
  }, [focus]);
  // Out of Focus, the page is where the author left it.
  useLayoutEffect(() => {
    if (focus || focusScroll.current === null) return;
    chapterCentre.current?.scrollTo?.({ top: focusScroll.current });
    focusScroll.current = null;
  }, [focus]);
  // The caret's line holds at the middle as the author types (R-12); with reduced motion it jumps.
  const holdCaret = useCallback((caret: { top: number; bottom: number }) => {
    if (!focusRef.current) return;
    const page = manuscriptRef.current;
    if (!page) return;
    const box = page.getBoundingClientRect();
    const delta = (caret.top + caret.bottom) / 2 - (box.top + box.height / 2);
    if (Math.abs(delta) < 4) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    page.scrollBy?.({ top: delta, behavior: reduce || Math.abs(delta) < 120 ? "auto" : "smooth" });
  }, []);
  useEffect(() => {
    if (view !== "manuscript" || phone) return;
    const onKey = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (mod && event.shiftKey && key === "f") {
        event.preventDefault();
        if (focusRef.current) leaveFocus();
        else enterFocus();
        return;
      }
      if (mod && !event.shiftKey && !event.altKey && key === "f" && richMode && !focusRef.current) {
        event.preventDefault();
        openFind();
        return;
      }
      // Esc leaves Focus unless something above the page took it: a menu in the prose, a dialog.
      if (event.key === "Escape" && focusRef.current && !event.defaultPrevented && document.querySelector("dialog[open], [role='menu']") === null) {
        leaveFocus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [view, phone, richMode, enterFocus, leaveFocus, openFind]);
  const moreItems: ToolMenuItem[] = [
    { key: "faces", label: "Speaker faces", state: margins.faces ? "On" : "Off", disabled: !margins.faces && voicesRecord === null, press: () => setMargins({ ...margins, faces: !margins.faces }), testId: "chapter-more-faces" },
    { key: "pictures", label: "Margin pictures", state: margins.pictures ? "On" : "Off", disabled: !margins.pictures && placedPictures.count === 0, press: () => setMargins({ ...margins, pictures: !margins.pictures }), testId: "chapter-more-pictures" },
    { key: "names", label: "Linked names", state: namesOn ? "On" : "Off", disabled: false, press: () => setNamesOn(!namesOn), testId: "chapter-more-names", separator: true },
    { key: "review-notes", label: "Review notes", state: !hasReviewNotes ? "None" : notesOn ? "On" : "Off", disabled: !hasReviewNotes, press: () => setNotesOn(!notesOn), testId: "chapter-more-review-notes" },
    {
      key: "names-here",
      label: "Names in this chapter",
      state: namesHere.length === 0 ? "None" : String(namesHere.length),
      disabled: namesHere.length === 0 || !namesOn || !richMode,
      children: namesHere.map((name) => ({ key: name.id, label: name.name, state: "", disabled: false, press: () => showName(name.id) })),
    },
    { key: "source", label: "Markdown source", state: richRefusal !== null ? "Only" : preferSource ? "On" : "Off", disabled: locked || richRefusal !== null, press: () => setPreferSource((on) => !on) },
    { key: "find", label: "Find", state: `${MOD}F`, disabled: !richMode, press: openFind, testId: "chapter-more-find" },
    {
      key: "shortcuts",
      label: "Shortcuts",
      state: "",
      disabled: false,
      separator: true,
      children: SHORTCUTS.map(([label, keys]) => ({ key: label, label, state: keys, disabled: true, press: () => {} })),
    },
  ];
  const focusPress = (
    <button type="button" className={cx("fy-ch__wbtn", focus && "fy-ch__wbtn--on")} aria-label="Focus" title={`Focus · ${MOD}Shift+F`} aria-pressed={focus} onClick={enterFocus} data-testid="chapter-focus">
      <FocusCorners size={16} />
    </button>
  );
  const comparePress = (
    <button type="button" className={cx("fy-ch__wbtn", comparing && "fy-ch__wbtn--on")} aria-label="Compare versions" title="Compare versions" aria-pressed={comparing}
      disabled={history.length === 0 || record === null} onClick={() => setComparing((open) => !open)} data-testid="chapter-compare-press">
      <PagesSide size={16} />
    </button>
  );
  const findBar = find === null ? null : (
    <FindBar
      query={find.query}
      count={found.count}
      current={found.current}
      onQuery={(query) => setFind({ query, index: 0 })}
      opened={findOpened}
      onStep={(delta) => setFind((open) => (open === null ? open : { ...open, index: open.index + delta }))}
      onClose={closeFind}
    />
  );
  const goalShare = goal.words > 0 ? Math.min(100, Math.round((words / goal.words) * 100)) : 0;
  const nameCard = nameHit === null || cardSheets.length === 0 ? null : (
    <NameCard
      sheets={cardSheets}
      rect={nameHit.rect}
      onEnter={holdName}
      onLeave={leaveName}
      onClose={closeName}
      onAsk={(sheet) => {
        closeName();
        // The name is what Chat is about now, not a passage still selected (codex on PR 1800).
        setSelection(null);
        setMarked(null);
        setNameAsk(sheet.name);
        setDock(true);
      }}
      onHear={(sheet) => {
        const sample = designatedVoiceSample(world.referenceKits.find((kit) => kit.sheetId === sheet.id) ?? null);
        if (sample !== null) void playClip({ id: `${worldId}/${sample.file}`, url: mediaUrl(worldSlug, sample.file), title: `${sheet.name} · voice` });
      }}
    />
  );
  const povSheet = chapter.pov === undefined ? undefined : world.sheets.find((sheet) => sheet.id === chapter.pov);
  const madeAll = audiobook.counts.total > 0 && audiobook.counts.made === audiobook.counts.total;
  const progressSteps: ProgressStep[] = [
    { key: "written", label: "Written", state: words > 0 ? "done" : "idle", value: `${words.toLocaleString()} of ${goal.words.toLocaleString()} words`, meta: `v${record?.version ?? chapter.version}`,
      action: <Button variant="ghost" onClick={() => chooseView("manuscript")}>Write</Button> },
    voicesRecord === null
      ? { key: "cast", label: "Cast", state: words > 0 ? "need" : "idle", value: castingNow ? "Casting…" : "Not cast",
          ...(words > 0 ? { action: <Button variant="ghost" disabled={locked || connection !== "open" || castingNow} onClick={() => castLinesPress()}>Cast the lines</Button> } : {}) }
      : { key: "cast", label: "Cast", state: toCastCount > 0 ? "need" : "done", value: castingNow ? "Casting…" : toCastCount > 0 ? paragraphsToCast(toCastCount) : `${speakers.length} speaker${speakers.length === 1 ? "" : "s"}`,
          meta: `${castLinesRead.length} line${castLinesRead.length === 1 ? "" : "s"} · narrator`,
          action: <Button variant="ghost" disabled={locked || connection !== "open" || castingNow} onClick={() => castLinesPress(toCastCount > 0 ? "changed" : undefined)}>Cast again</Button> },
    { key: "read", label: "Read", state: madeAll ? "done" : audiobook.counts.made > 0 ? "need" : "idle",
      value: audiobook.counts.made > 0 ? `${audiobook.counts.made} of ${audiobook.counts.total} blocks` : "Not read",
      ...(placedPictures.count > 0 ? { meta: `${placedPictures.count} picture${placedPictures.count === 1 ? "" : "s"}` } : {}),
      ...(voicesRecord !== null ? { action: audiobook.counts.made > 0 ? <ListenButton worldId={worldId} production={production} chapterId={chapter.id} /> : <Button variant="ghost" onClick={() => chooseView("audiobook")}>Open Audiobook</Button> } : {}) },
    // Mixed once the chapter has a timing: playback then uses its mix (SPEC-047 R-179).
    { key: "mixed", label: "Mixed", state: audiobook.timed ? "done" : "idle", value: audiobook.timed ? "Mixed" : "Not started",
      ...(audiobook.counts.made > 0 ? { action: <Button variant="ghost" onClick={() => chooseView("timing")}>Open Audio Studio</Button> } : {}) },
  ];
  const overview = view !== "chapter" ? null : (
    <ChapterOverview
      picture={heroFile === null ? null : mediaUrl(worldSlug, heroFile)}
      strip={<BookStrip chapters={activeChapters.map((c) => ({ id: c.id, order: c.order, title: c.title, words: c.words ?? 0, planned: (c.words ?? 0) === 0 }))} current={chapter.id} onChapter={goChapter} />}
      title={<SceneTitle title={chapter.title} locked={locked} onCommit={(title) => plan({ title })} />}
      synopsis={chapter.synopsis}
      meta={<>
        {povSheet !== undefined && <span className="fy-chov__pov">{portraitOf(povSheet.id) !== null && <img src={portraitOf(povSheet.id)!} alt="" />}{povSheet.name}</span>}
        {chapter.when !== undefined && chapter.when !== "" && <span>{chapter.when}</span>}
        <span>{words.toLocaleString()} words</span>
        <span>{shownStatus}</span>
      </>}
      actions={<>
        {phone ? null : audiobook.counts.made > 0 ? <ListenButton worldId={worldId} production={production} chapterId={chapter.id} /> : words > 0 ? (pageReadControl ?? null) : <>
          <Button variant="primary" disabled={locked} onClick={() => { chooseView("manuscript"); askContinue("draft", firstPrompt(live, chapter.synopsis)); }}><Sparkle size={14} /> Draft with Arke</Button>
          <Button onClick={() => chooseView("manuscript")}>Write</Button>
        </>}
        {/* Nothing to review before a word is written (227x). */}
        {words > 0 && reviewControl}
      </>}
      views={viewNav}
      cast={castCards.length > 0 ? <CastCards cards={castCards} selected={castOpen} onCard={(key) => (key === "narrator" ? setNarratorOpen(true) : setCastOpen((open) => (open === key ? null : key)))} /> : null}
      voiceCard={voiceCard}
      steps={<ProgressSteps steps={progressSteps} />}
      pictures={pictureFiles.map(([, picture]) => mediaUrl(worldSlug, picture.file))}
      onPicture={(index) => {
        const key = pictureFiles[index]?.[0];
        chooseView("audiobook");
        if (key === undefined) return;
        // A mark's key names its block and its sentence (design turn 237): its block, then the mark, as its chip opens it.
        const block = pictureKeyParts(key).block;
        selectBlock(block);
        setMarkKey(key === block ? null : key);
      }}
      illustrate={<Button variant="ghost" onClick={() => chooseView("audiobook")}>Illustrate</Button>}
      continuity={continuitySection}
      versions={<>
        {bookSection}
        {stale && <p className="fy-ch__moved">overview moved · v{chapter.draftedAgainst} → v{production.story?.version}</p>}
        {versionsSection}
      </>}
      // The Voices panel keeps what the cards cannot carry — the cast's stamp, Stop while casting,
      // a voice the catalogue cannot speak — beside the cards it details (SPEC-056 R-37, R-38).
      more={<>{voicesSection}{styleSection}{impliesSection}{drawsSection}</>}
    />
  );
  return (
    <div className={cx("fy-sw", view === "timing" && "fy-sw--audio-studio")} data-screen="chapter" data-testid="chapter-workspace" data-dock={dock ? "true" : "false"} data-view={view} data-chat={globalChat ? "global" : undefined} data-room={room ? "true" : undefined} data-focus={focus ? "true" : undefined}>
      {view === "timing" && <AudioStudioWorkspace key={`${worldId}/${prodId}/${chapter.id}`} book={production.meta.title} title={chapter.title}
        worldId={worldId} productionId={prodId} chapterId={chapter.id} chapterFile={chapter.file} slug={worldSlug}
        connection={connection} stamp={audiobook.lastRecord?.seq} rows={audiobook.rows} timing={audiobook.timing}
        passage={audiobook.selected} onPassage={audiobook.setSelected}
        onBack={() => chooseView("audiobook")} onExport={openChapterExport} exportDisabled={connection !== "open" || record === null}
        propose={<div className="fy-audio-studio__propose"><p>Discuss the arrangement with Arke. Review proposed changes before applying them.</p></div>}
        conversation={context => <ProductionConversation worldId={worldId} productionId={prodId} entry={{ kind: "production", productionId: prodId }} subject={dockSubject}
          dock={{ title: "Arke", subject: chapter.title, conversationFirst: true, subjectPrefix: `${context} ${dockPrefix}`, about: chapterLabel }} placeholder={"Ask about " + chapterLabel} emptyLine={"No conversation about " + chapterLabel + " yet."} />}
      />}
      <main className="fy-sw__centre" ref={chapterCentre} hidden={view === "timing"}>
        {/* 194h: one line, the chevron back to Chapters and the chapter's title, in every view, so
            the bar stays put when the switch below it changes view (the master draws Audiobook). */}
        {phone && (phoneRoom ? (
          // R-7 on a phone: back, title, goal and ⋯; the ⋯ carries the views, Brief and the read.
          <SceneBackRow back="Chapters" title={chapter.title} onBack={() => navigate(`/w/${worldId}/p/${prodId}/story/chapters`)} beside={<GoalRing words={words} goal={goal.words} source={goal.source} />}>
            <Button onClick={() => setNotesOpen(true)}>Brief</Button>
            <Button onClick={() => setDock(true)}>Ask Arke</Button>
            {paragraphs.length > 0 && stagedDraft === undefined && !pageRead.reading && !voicedRead.reading && <Button onClick={read.begin}>Read the chapter</Button>}
            {paragraphs.length > 0 && stagedDraft === undefined && voicesRecord !== null && !pageRead.reading && !voicedRead.reading && <Button onClick={readVoiced.begin}>Read voiced chapter</Button>}
            <Button onClick={() => chooseView("chapter")}>Chapter</Button>
            <Button onClick={() => chooseView("audiobook")}>Audiobook</Button>
            <Button onClick={() => chooseView("timing")}>Audio Studio</Button>
            {!locked && richRefusal === null && <Button onClick={() => setPreferSource((on) => !on)}>{preferSource ? "Rich text" : "Markdown source"}</Button>}
          </SceneBackRow>
        ) : <SceneBackRow back="Chapters" title={chapter.title} onBack={() => navigate(`/w/${worldId}/p/${prodId}/story/chapters`)} {...(barArke !== null ? { press: barArke } : {})}><Button onClick={() => setNotesOpen(true)}>Notes</Button><Button onClick={() => setDock(true)}>Ask Arke</Button></SceneBackRow>)}
        {phoneRoom && (pageRead.reading || voicedRead.reading) && <div className="fy-ch__phone-read">{readControl}</div>}
        {overview}
        <ManuscriptReviewPassage chapterId={chapter.id} hash={chapter.hash} />
        {view === "chapter" || phoneRoom ? null : room ? (
          <WritingBar
            brief={compact ? notesOpen : brief}
            onBrief={() => (compact ? setNotesOpen((open) => !open) : setBriefChoice(!brief))}
            previous={previousChapter === null ? null : { id: previousChapter.id, title: previousChapter.title }}
            next={nextChapter === null ? null : { id: nextChapter.id, title: nextChapter.title }}
            onChapter={(id) => navigate(`/w/${worldId}/p/${prodId}/story/chapters/${encodeURIComponent(id)}`)}
            views={viewNav}
            lead={readControl}
            goal={<GoalRing words={words} goal={goal.words} source={goal.source} />}
          >
            {focusPress}
            {comparePress}
            <ToolMenu icon label="More" items={moreItems} testId="chapter-more" />
          </WritingBar>
        ) : (
        <header className="fy-sw__head">
          {reviewControl}
          {/* The page head is the Manuscript's (design turn 194, rule 2): the label, the title, the
              synopsis and the marks are set there. Audiobook and Timing open on their toolbar, and
              the chapter's title is the app bar's last crumb. */}
          {view === "manuscript" && (
          <>
          <p className="fy-sw__breadcrumb">
            CHAPTER {String(chapter.order).padStart(2, "0")} OF {production.chapters.length}
          </p>
          <div className="fy-sw__headline">
            <h1 className="fy-sw__title">
              <SceneTitle title={chapter.title} label="Chapter title" locked={locked} startEditing={freshChapter} onCommit={(title) => plan({ title })} />
            </h1>
            <div className="fy-sw__actions">
              {/* Not while a draft stands in the prose's place: the read speaks the saved chapter,
                  and the words on screen are the draft's (codex, PR 879). */}
              {/* In Audiobook the head's presses sit on the view row with the reading (turn 165a). */}
              {/* One outline press reads the chapter (126a); a cast chapter's voiced read is its
                  menu, not a second button beside it (design turn 192). While either reads, its
                  own controls stand in the press's place. */}
              {readControl}
            </div>
          </div>
          {/* The synopsis, typed where it reads (turn 127), the way the scene's is. */}
          {/* Two lines until it is pressed (design turn 192, 129a's one line under the title):
              a press opens it to type, or, locked, to read whole. */}
          {locked ? (
            chapter.synopsis !== undefined && chapter.synopsis !== "" ? (
              <div
                className={cx("fy-sbsynopsis fy-ch__synopsis--locked fy-ch__synopsis-clamp", synopsisOpen && "fy-ch__synopsis-clamp--open")}
                onClick={() => setSynopsisOpen((open) => !open)}
              >
                {chapter.synopsis}
              </div>
            ) : null
          ) : (
            <EditableText
              value={chapter.synopsis ?? ""}
              placeholder="What this chapter is for."
              className="fy-sbsynopsis fy-ch__synopsis-clamp"
              rows={2}
              maxLength={CHAPTER_PLAN_LIMITS.synopsis}
              onCommit={(next) => plan({ synopsis: next.trim() === "" ? null : next.trim() })}
            />
          )}
          <div className="fy-sw__context" aria-label="Chapter state">
            {/* Unset, a mark is a quiet press to set it, and on a narrow screen (where the plan
                is set in Notes) not drawn at all (design turn 192): an empty pill says nothing. */}
            {compact ? (
              chapter.pov ? <span className="fy-ch__mark"><span>{sheetName(chapter.pov)}</span></span> : null
            ) : (
            <span className={cx("fy-ch__mark", !chapter.pov && "fy-ch__mark--unset")}>
              <select
                className="fy-ch__pick"
                aria-label="Point of view"
                value={chapter.pov ?? ""}
                disabled={locked}
                onChange={(e) => plan({ pov: e.target.value === "" ? null : e.target.value })}
              >
                <option value="">+ Point of view</option>
                {characters.map((sheet) => (
                  <option key={sheet.id} value={sheet.id}>
                    {sheet.name}
                  </option>
                ))}
              </select>
            </span>
            )}
            {/* Read-only (locked, or the compact head) with no time set, there is nothing to show
                and nothing to press: the mark stays out rather than standing as an empty pill. */}
            {(locked || compact) && !chapter.when ? null : (
              <span className="fy-ch__mark">
                {locked || compact ? (
                  <span className="fy-mono">{chapter.when}</span>
                ) : (
                  <EditableText
                    value={chapter.when ?? ""}
                    placeholder="When"
                    className="fy-ch__when"
                    rows={1}
                    maxLength={CHAPTER_PLAN_LIMITS.when}
                    onCommit={(next) => plan({ when: next.trim() === "" ? null : next.trim() })}
                  />
                )}
              </span>
            )}
            <span>{shownStatus}</span>
            <span>{words.toLocaleString()} words{compact && ` · ${waiting !== null ? `${waiting} waiting` : saveRefusal !== null ? "not saved" : saving ? "saving" : "saved"}`}</span>
            {!compact && <span>{waiting !== null ? `${waiting} waiting` : saveRefusal !== null ? "not saved" : saving ? "saving" : "saved"}</span>}
            {stale && (
              <span className="fy-ch__moved">
                overview moved · v{chapter.draftedAgainst} → v{production.story?.version}
              </span>
            )}
          </div>
          </>
          )}
          {/* The view row (turn 146): the Chapters door's seg, Manuscript or Audiobook. In Audiobook it
              is the whole head, one line (design turn 194, rule 1): the reading, Notes, the speaker
              filter, then Direct and illustrate, the priced read, Listen and the Arke press. */}
          <div className="fy-ch__viewline" ref={viewLine} data-narrow={view === "audiobook" && narrowToolbar ? "true" : undefined}>
            {viewNav}
            {compact && <div className="fy-ch__compact-actions">{view === "manuscript" && paragraphs.length > 0 && stagedDraft === undefined && !voicedRead.reading && <PageReadControl read={read} label={<><Play size={18} /><span className="fy-sr-only">Read the chapter</span></>} />}{view === "manuscript" && paragraphs.length > 0 && stagedDraft === undefined && voicesRecord !== null && !pageRead.reading && <PageReadControl read={readVoiced} label={phone ? <><Speaker size={18} /><span className="fy-sr-only">Read voiced chapter</span></> : "Voiced"} />}{/* In Audiobook, Notes is the reading's book and chapter note (194, rule 5); the rail's sheet is the Manuscript's. */}{view !== "audiobook" && <button type="button" className="ui-btn ui-btn--secondary" aria-label="Notes" onClick={() => setNotesOpen(true)}><FileText size={18} />{phone ? <span className="fy-sr-only">Notes</span> : "Notes"}</button>}</div>}
            {view === "audiobook" && (
              <>
                {/* Folded, the reading is the ⋯'s first item and opens from there (design turn 203). */}
                <ReadingMenu
                  reading={production.audiobook?.reading ?? "narrator"}
                  narrator={audiobook.narrator.label ?? narratorName}
                  disabled={audiobook.run?.state === "reading" || connection !== "open"}
                  onReading={(reading) => setAudiobookReading(worldId, prodId, reading)}
                  onNarrator={() => setNarratorOpen(true)}
                  {...(narrowToolbar ? { external: { open: readingOpen, onClose: closeReadingMenu } } : {})}
                />
                {/* The book note and the chapter note behind one press (194, rule 5; turn 184, R-53). */}
                <NotesPress
                  worldId={worldId}
                  productionId={prodId}
                  chapterFile={chapter.file}
                  notes={audiobookReadingNotes(production.audiobook, chapter.id)}
                  disabled={connection !== "open" || audiobook.run?.state === "reading"}
                />
                {record !== null && <AudiobookFilterMenu filters={audiobook.filters} filter={audiobook.filter} onFilter={audiobook.setFilter} />}
                {/* Blocks · 3 changed (design turn 198, rule 10): after the filter once a seam is set by hand; on a phone it is in the ⋯. */}
                {/* Blocks stands from the start (design turn 201, rule 1); on a phone it is the ⋯ menu's. */}
                {!phone && audiobook.blocks !== null && <BlocksPress {...audiobook.blocks} />}
                {/* The paragraphs an edit left to cast (design turn 198h), after the filter; on a phone they head the ⋯ (198j). */}
                {record !== null && !phone && stagedDraft === undefined && audiobook.castPress}
                <span className="fy-ch__viewpush" />
                {/* Below 1100 (194, rule 15) the line ends with the Direct and illustrate ⋯ and the
                    tablet's Arke press; the read and Listen are held at the foot, under the list. */}
                {stagedDraft === undefined && (narrowToolbar ? audiobook.headMenu : audiobook.head)}
                {stagedDraft === undefined && !phone && <button type="button" className="fy-ab__pill" disabled={connection !== "open"} onClick={openChapterExport} data-testid="audiobook-chapter-export">Export…</button>}
                {/* Listen (design turn 186): the book from this chapter, after the chapter's own read. */}
                {stagedDraft === undefined && !narrowToolbar && <ListenButton worldId={worldId} production={production} chapterId={chapter.id} solid />}
                {!phone && arkePress}
              </>
            )}
          </div>
        </header>
        )}

        <div className={cx("fy-ch__body", view !== "manuscript" && "fy-ch__body--audiobook")} hidden={view === "chapter"} data-brief={room ? (brief ? "open" : "closed") : undefined}>
          {view === "audiobook" && (
            <div className="fy-ch__manuscript" data-testid="audiobook-column" ref={audiobookColumn}>
              {audiobook.sounding !== null && (
                <div className="fy-ch__band" data-testid="audiobook-band">
                  <span className="fy-ch__band-who">{audiobook.sounding.mark}</span>
                  <span className="fy-ch__band-push" />
                  <span className="fy-ch__band-line">{audiobook.sounding.block.text}</span>
                </div>
              )}
              {openFailure !== null ? (
                <EmptyState title={openFailure} />
              ) : record === null ? (
                <p className="fy-bible__empty">Opening…</p>
              ) : (
                <>
                <AudiobookBlocks
                  brackets={audiobook.brackets}
                  onReRead={audiobook.makeAgain}
                  onKeepSplit={audiobook.keepSplit}
                  keepSplitDisabled={audiobook.keepSplitDisabled}
                  reReadPrice={audiobook.reReadPrice}
                  {...(pinChoices !== null ? { choices: pinChoices, onPin: pinBlock } : {})}
                  filter={audiobook.filter}
                  marker={audiobook.marker}
                  onMarker={audiobook.setMarker}
                  modelOf={audiobook.modelOf}
                  onDirect={audiobook.setDirection}
                  rows={audiobook.rows}
                  sounding={audiobook.sounding}
                  selected={audiobook.selected}
                  onSelectionChange={setBlockSelection}
                  onSelect={(key) => {
                    blockOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                    setMarkKey(null);
                    selectBlock(key);
                  }}
                  slug={worldSlug}
                  pictures={chapterPictures}
                  // A mark pressed, or `+ Picture` at a sentence (design turn 237b, 237c): its block, its Picture tab.
                  pictureKey={pictureKey}
                  onPicture={(block, key) => {
                    blockOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                    selectBlock(block);
                    setMarkKey(key);
                  }}
                  onMove={(from, to) => moveAudiobookPicture(worldId, prodId, chapter.file, from, to)}
                  // Join and Split on hover (design turn 198); none while a read runs.
                  {...(!audiobook.seams.held ? { seams: { gaps: audiobook.seams.gaps, onPress: audiobook.seams.press } } : {})}
                  madeAgain={audiobook.seams.madeAgain}
                  onPlayOne={(row) => {
                    if (row.artifact === null) return;
                    void playClip({ id: row.artifact.id, url: mediaUrl(worldSlug, `artifacts/${row.artifact.file}`), title: `${chapter.title} · ${row.mark}`, sub: "audiobook · one block" });
                  }}
                />
                </>
              )}
              {audiobook.uploadDialog}
              {linesFor !== null && (
                <SpeakerLinesDialog
                  worldId={worldId}
                  productionId={prodId}
                  speaker={linesFor.speaker}
                  label={linesFor.label}
                  tone={(() => {
                    const row = audiobook.rows.find((candidate) => (candidate.speakerKey === null ? "narrator" : (candidate.block.sheet ?? candidate.block.speaker)) === linesFor.speaker);
                    return row === undefined || row.speakerKey === null ? "narrator" : row.colour === null ? "none" : String(row.colour);
                  })()}
                  onClose={() => setLinesFor(null)}
                />
              )}
            </div>
          )}
          <div className="fy-ch__manuscript" ref={manuscriptRef} hidden={view !== "manuscript"} data-names={namesOn ? undefined : "off"} data-margins={marginItems.length > 0 ? "true" : undefined} data-notes={room && notesShown ? "true" : undefined} data-compare={room && comparing ? "true" : undefined}
            onClick={event => { openTellMark(event.target); }}
            onContextMenu={event => { if (phoneRoom && openTellMark(event.target)) event.preventDefault(); }}>
            {room && findBar}
            {phoneRoom && tellNote && <button className="fy-tell-opener" type="button" onClick={() => setTellSheet(true)}>AI tells · {openTellCount ? `${openTellCount} open` : "Review"}</button>}
            {phoneRoom && tellSheet && tellNote && <PageSheet open title="AI tells" className="fy-tell-sheet" preserveReturnFocus onClose={() => setTellSheet(false)}>{tellNote}</PageSheet>}
            {room && notesShown && (
              <ReviewNotes
                host={manuscriptRef.current}
                placed={heldRewrite ? [] : reviewPlaced.placed}
                lost={heldRewrite ? [] : reviewPlaced.lost}
                current={noteOpen}
                // A review of words since changed decides nothing, as its report says.
                disabled={decisionHeld}
                onCurrent={setCurrentNote}
                onFix={fixNote}
                onDecide={decideNote}
                passageCount={openTellCount}
              >{tellNote}</ReviewNotes>
            )}
            {room && comparing && record !== null && (
              <CompareVersions
                {...(record.rewriteVersions ? { rewriteVersions: record.rewriteVersions } : {})}
                // Every kept version, not the sidebar's newest twelve (codex on PR 1802).
                kept={[...(record.versions ?? [])].sort((a, b) => a - b)}
                now={{ version: record.version, body: live }}
                read={readVersion}
                locked={locked}
                onRestore={(version) => {
                  restoreChapter(worldId, prodId, chapter.file, version);
                  setComparing(false);
                }}
                onClose={() => setComparing(false)}
              />
            )}
            {(room || phoneRoom) && (
              <DocHead called={called} title={chapter.title} locked={locked} fresh={freshChapter} onTitle={(title) => plan({ title })}>
                {/* The plan stays while Arke's first draft waits under it (227v). */}
                {record !== null && (record.body ?? "").trim() === "" && (
                  <BriefFields page synopsis={chapter.synopsis} pov={chapter.pov} when={chapter.when} goal={goal.words} goalSource={goal.source}
                    characters={characters} locked={locked} onPlan={(changes) => plan(changes)} onNewCharacter={newCharacter} />
                )}
              </DocHead>
            )}
            {room && !locked && !stagedDraft && !draftConflict && !saveRefusal && record &&
              <ChapterWriters source={{ worldId, productionId: prodId, chapterId: chapter.id, hash: record.hash }}
                ready={connection === "open" && draft === null && !saving} />}
            {room && !locked && !stagedDraft && !draftConflict && !saveRefusal && record &&
              <ChapterWorkflows source={{ worldId, productionId: prodId, chapterId: chapter.id, hash: record.hash }}
                ready={connection === "open" && draft === null && !saving} />}
            {room && !locked && !stagedDraft && !draftConflict && !saveRefusal && record && searchParams.has("reports") &&
              <ChapterReports worldId={worldId} productionId={prodId} chapterId={chapter.id} file={chapter.file}
                hash={record.hash} body={live} watch={reportWatch}
                ready={connection === "open" && draft === null && !saving} />}
            {povReview}
            {earlierDraft && candidateDraft !== undefined && <div className="fy-ch__band" data-testid="earlier-draft">
              <span>Earlier draft · based on v{draftBaseVersion}; accepted manuscript is v{record?.version}.</span>
              <Button size="sm" disabled={pending || saving || draft !== null} onClick={() => setReviewingEarlier(stagedDraft === undefined ? earlierKey : null)}>
                {stagedDraft === undefined ? "Review earlier draft" : "Edit accepted manuscript"}
              </Button>
              <Button size="sm" disabled={pending || connection !== "open"} onClick={() => discardProposal(worldId, candidateDraft.staged.proposal.id)}>Discard earlier draft</Button>
              {!compact && stagedDraft !== undefined && versionControls !== undefined && versions.length > 1 && <span className="fy-pageheld__versions" data-testid="earlier-draft-versions">
                <button type="button" className="fy-ch__wbtn" aria-label="Previous version" disabled={versionControls.at === 0} onClick={versionControls.onPrevious}><ChevronLeft size={14} /></button>
                <span className="fy-mono">{versionControls.at + 1} of {versionControls.count}</span>
                <button type="button" className="fy-ch__wbtn" aria-label="Next version" disabled={versionControls.at === versionControls.count - 1} onClick={versionControls.onNext}><ChevronRight size={14} /></button>
              </span>}
            </div>}
            {voicedAt !== null && (
              <div className="fy-ch__band" data-testid="voiced-band">
                <span className="fy-ch__band-who">{voicedAt.speaker === undefined ? narratorName : voicedAt.sheet !== undefined ? sheetNameOf(voicedAt.sheet) : voicedAt.speaker}</span>
                <span className="fy-mono">{(voicedRead.at ?? 0) + 1} of {voiced.blocks.length}</span>
                <span className="fy-ch__band-push" />
                <span className="fy-ch__band-line">{voicedAt.text}</span>
              </div>
            )}
            {openFailure !== null ? (
              <EmptyState title={openFailure} />
            ) : record === null ? (
              <EmptyState title="Opening…" />
            ) : stagedDraft !== undefined && passageChange !== null && coarse ? (
              <div className="fy-ch__prose fy-ch__touch-draft" aria-label="Arke's passage">
                {(() => {
                  const body = stagedDraft.body ?? live, from = passageChange.start, to = from + passageChange.after.length;
                  const first = passageParagraphs.find(p => p.end >= from)?.start ?? from;
                  const last = passageParagraphs.find(p => p.end >= to)?.end ?? to;
                  return <>
                    {chapterParagraphs(body.slice(0, first)).map((p,i) => <p key={`before-${i}`}>{p}</p>)}
                    <section className="fy-passage-band">
                      <header><Sparkle size={14} /><strong>Arke’s passage</strong><span>{countWords(passageChange.before)} → {countWords(passageChange.after)} words · against v{record.version}</span></header>
                      <p>{body.slice(first,from)}{segments.map((segment,i) => segment.kind === "same" ? <span key={i}>{segment.text}</span> : <span key={i}>{segment.before && <del>{segment.before}</del>}{segment.after && <ins>{inserted[i]}</ins>}</span>)}{body.slice(to,last)}</p>
                      {choosing && <div className="fy-passage-edits">{segments.filter(segment => segment.kind === "edit").map(segment => <button type="button" key={segment.index} disabled={keeping !== null || accepting !== null} aria-pressed={!refused.has(segment.index)} onClick={() => toggleEdit(segment.index)}><b>“{segment.after || segment.before}”</b><span className={cx("fy-ch__edit-state", refused.has(segment.index) && "fy-ch__edit-state--refused")}>{refused.has(segment.index) ? "Refused" : "Kept"}</span></button>)}</div>}
                    </section>
                    {chapterParagraphs(body.slice(last)).map((p,i) => <p key={`after-${i}`}>{p}</p>)}
                  </>;
                })()}
              </div>
            ) : stagedDraft !== undefined && passageChange !== null ? (
              <div className="fy-ch__prose">
                {/* A passage waits (turn 128): the replacement stands in the passage's place, the
                    rest of the chapter untouched, and the band counts the span both ways. */}
                {/* Decided on the page, the held bar says all this (227e); the band is for the thread's. */}
                {!decidedOnPage && <div className="fy-ch__band">
                  <span className="fy-ch__band-who">Arke&rsquo;s passage</span>
                  <span>· {countWords(passageChange.before).toLocaleString()} → {countWords(passageChange.after).toLocaleString()} words</span>
                  {choosing && <span>· {keptCount} of {editCount} changes kept</span>}
                  <span>· against v{record.version}</span>
                  <span className="fy-ch__band-push" />
                  <span>decide in the thread</span>
                </div>}
                <div className="fy-ch__draft-passage" aria-label="Arke's passage">
                  {passageParagraphs.map((paragraph, i) => {
                    // Inclusive at both ends, and at least one character wide (codex on PR 899):
                    // a deletion at a paragraph's first character, or of a whole paragraph, is a
                    // zero-width span on a boundary, and the paragraph it touches is still marked.
                    const from = passageChange.start;
                    const to = from + Math.max(passageChange.after.length, 1);
                    const changed = paragraph.end >= from && paragraph.start <= to;
                    // With edits to choose among, the paragraph the span starts in carries the
                    // whole span as edits, and any later paragraph the span reached is not drawn
                    // twice: the edits are the passage, head and tail around them as they stand.
                    if (continuationAt !== null && changed) {
                      // Written on from the caret: the paragraph as it was, then Arke's words in grey.
                      const body = stagedDraft.body ?? live;
                      const a = Math.min(paragraph.end, Math.max(paragraph.start, continuationAt.start));
                      const b = Math.max(a, Math.min(paragraph.end, continuationAt.end));
                      return (
                        <p key={i}>
                          {body.slice(paragraph.start, a)}
                          <span className="fy-ch__ghost" aria-describedby={ghostNote}>{body.slice(a, b)}</span>
                          {body.slice(b, paragraph.end)}
                        </p>
                      );
                    }
                    if ((!choosing && !heldRewrite) || !changed) {
                      const line = (
                        <p key={i} className={changed ? "fy-ch__passage" : undefined}>
                          {renderInlineMarkdown(paragraph.text)}
                        </p>
                      );
                      if (!cut || anchorParagraph !== i) return line;
                      // A cut replaces nothing, so what goes is drawn beside the paragraph it
                      // touched, on the side it stood (codex on PR 1232).
                      return passageChange.start <= paragraph.start
                        ? <Fragment key={i}>{struck}{line}</Fragment>
                        : <Fragment key={i}>{line}{struck}</Fragment>;
                    }
                    const body = stagedDraft.body ?? live;
                    // The first paragraph the span touches draws it, even when the span begins in
                    // the blank line before it (a paragraph removed whole).
                    if (anchorParagraph !== i) return null;
                    const endOfSpan = from + passageChange.after.length;
                    // The passage runs to the end of the last paragraph the span touches — the
                    // same paragraphs marked changed above, and drawn nowhere else — found by the
                    // spans, not by a separator, so a blank line holding spaces is still a
                    // boundary (codex on PR 1232).
                    const touched = passageParagraphs.filter((p) => p.end >= from && p.start <= to);
                    const tailEnd = Math.max(endOfSpan, touched[touched.length - 1]?.end ?? endOfSpan);
                    return (
                      <p key={i} className="fy-ch__passage fy-ch__passage--choose">
                        {body.slice(Math.min(paragraph.start, from), from)}
                        {edits()}
                        {body.slice(endOfSpan, tailEnd)}
                      </p>
                    );
                  })}
                  {/* A passage cut from the chapter's end may touch no paragraph that is left
                      (codex on PR 1232): what goes is drawn where it stood, so there is something
                      to decide on the page as well as on the card. */}
                  {anchorParagraph === -1 && (choosing
                    ? <p className="fy-ch__passage fy-ch__passage--choose">{edits()}</p>
                    : struck ?? <p className="fy-ch__passage"><del>{passageChange.before.trim()}</del></p>)}
                </div>
              </div>
            ) : stagedDraft !== undefined ? (
              <div className="fy-ch__prose">
                {!decidedOnPage && <div className="fy-ch__band">
                  <span className="fy-ch__band-who">Arke&rsquo;s draft</span>
                  {stagedDraft.body !== null && <span>· {countWords(stagedDraft.body).toLocaleString()} words</span>}
                  <span>· against v{record.version}</span>
                  <span className="fy-ch__band-push" />
                  <span>decide in the thread</span>
                </div>}
                {/* Read, not edited: the draft waits where it will land (R-27). What it adds after
                    the prose is grey, a suggestion; a draft that rewrites is grey throughout. */}
                <div className="fy-ch__draft" aria-label="Arke's draft">
                  <span id={ghostNote} className="fy-sr-only">Suggested by Arke, not yet kept</span>
                  {draftAdds === null
                    ? chapterParagraphs(stagedDraft.body ?? live).map((paragraph, i) => (
                        <p key={i} className="fy-ch__ghost" aria-describedby={ghostNote}>{paragraph}</p>
                      ))
                    : (() => {
                        // Words that run on from the last paragraph stand in it, as they will land;
                        // only what follows a blank line is a paragraph of its own (codex on PR 1806).
                        const own = chapterParagraphs(live);
                        const blank = draftAdds.search(/\n[ \t]*\n/);
                        const inline = /^\s*\n[ \t]*\n/.test(draftAdds) ? "" : blank < 0 ? draftAdds : draftAdds.slice(0, blank);
                        return <>
                          {own.map((paragraph, i) => (
                            <p key={`live-${i}`}>
                              {paragraph}
                              {i === own.length - 1 && inline.trim() !== "" && <span className="fy-ch__ghost" aria-describedby={ghostNote}>{inline}</span>}
                            </p>
                          ))}
                          {chapterParagraphs(draftAdds.slice(inline.length)).map((paragraph, i) => (
                            <p key={`adds-${i}`} className="fy-ch__ghost" aria-describedby={ghostNote}>{paragraph}</p>
                          ))}
                        </>;
                      })()}
                </div>
              </div>
            ) : richMode ? (
              <div className="fy-ch__prose">
                {live.trim() === "" && text.trim() === "" && !locked && <Button className="fy-ch__askdraft" onClick={() => askContinue("draft", firstPrompt(live, chapter.synopsis))}><Sparkle size={14} /> Draft with Arke</Button>}
                <RichMarkdownEditor
                  // Remounting on the record is what re-reads the document; without it a second
                  // chapter would open into the first one's editor, holding the first one's text.
                  key={`${chapter.id}:${epoch.current}`}
                  value={text}
                  onChange={onChange}
                  onSelect={onSelect}
                  placeholder={PLACEHOLDER}
                  ariaLabel={called}
                  onEditor={(live) => {
                    editorRef.current = live;
                    setWriting(live !== null && live.isFocused);
                    live?.on("focus", () => setWriting(true));
                    // Focus moving into the format bar is still writing (codex on PR 1814): a keyboard
                    // user tabs from the page to Bold, and the bar must not go from under them.
                    live?.on("blur", ({ event }) => {
                      if (!(event.relatedTarget instanceof Element && event.relatedTarget.closest(".fy-formatbar"))) setWriting(false);
                    });
                  }}
                  extraCommands={arkeCommands}
                  reviewMarks={notesShown ? { marks: reviewPlaced.placed.map((note) => ({ n: note.n, text: quoteText(note.finding.quote), nth: note.nth })), current: noteOpen } : { marks: [], current: null }}
                  tellMarks={tellMarks}
                  onContinue={() => askContinue("continue")}
                  linkedNames={linkedNames}
                  {...(namesOn ? { onName } : {})}
                  mentions={mentions}
                  writingAids
                  find={find}
                  onFind={(count, current) => setFound((was) => (was.count === count && was.current === current ? was : { count, current }))}
                  onCaret={(caret) => {
                    lastTyped.current = Date.now();
                    holdCaret(caret);
                  }}
                  margins={marginItems}
                />
                {nameCard}
              </div>
            ) : (
              <textarea
                className="fy-ch__source"
                value={text}
                onChange={(e) => onChange(e.target.value)}
                onSelect={onTextareaSelect}
                onKeyUp={onTextareaSelect}
                onMouseUp={onTextareaSelect}
                spellCheck
                placeholder={PLACEHOLDER}
                aria-label={called}
              />
            )}
            {draftConflict && !locked && (
              <div role="alert">
                <p>Not saved · your draft is kept. Choose which text to keep.</p>
                <details><summary>Saved chapter</summary><pre>{live || "Empty chapter"}</pre></details>
                <Button onClick={() => {
                  conflictRef.current = false;
                  setDraftConflict(false);
                  setSaveRefusal(null);
                  setSaving(true);
                  flushSave(draftRef.current ?? live);
                }}>Save my draft</Button>
                <Button onClick={() => {
                  conflictRef.current = false;
                  setDraftConflict(false);
                  draftRef.current = null;
                  setDraft(null);
                  setSaveRefusal(null);
                  epoch.current += 1;
                }}>Use saved chapter</Button>
              </div>
            )}
            {/* The press beside a selection (turn 128). Mouse-down is swallowed so the press does
                not collapse the selection it is about before the click lands. */}
            {arkePrompt !== null && !locked && (
              <ArkePrompt
                kind={arkePrompt.kind}
                at={arkePrompt.at}
                characters={characters}
                onAsk={(what) => askContinue(arkePrompt.kind, what)}
                onClose={() => {
                  setArkePrompt(null);
                  // The caret where it was, so the next keystroke writes on (codex on PR 1808).
                  editorRef.current?.commands.focus();
                }}
              />
            )}
            {marked !== null && !locked && !coarse && (
              <SelectionBar
                key={marked.text}
                at={marked.at}
                format={richMode && editorRef.current !== null && !editorRef.current.isDestroyed ? (() => {
                  const live = editorRef.current;
                  return {
                    bold: live.isActive("bold"),
                    italic: live.isActive("italic"),
                    quote: live.isActive("blockquote"),
                    // Setting the selection again after the mark re-reports it, so the passage the
                    // bar would ask about is quoted as formatted (codex on PR 1804).
                    onBold: () => { const { from, to } = live.state.selection; void live.chain().focus().toggleBold().setTextSelection({ from, to }).run(); },
                    onItalic: () => { const { from, to } = live.state.selection; void live.chain().focus().toggleItalic().setTextSelection({ from, to }).run(); },
                    onQuote: () => { const { from, to } = live.state.selection; void live.chain().focus().toggleBlockquote().setTextSelection({ from, to }).run(); },
                  };
                })() : null}
                words={countWords(marked.text)}
                refused={marked.refused}
                reports={record && stagedDraft === undefined && draft === null && !saving && !draftConflict &&
                  !saveRefusal && connection === "open" && <PassageReports worldId={worldId} productionId={prodId}
                    chapterId={chapter.id} body={live} hash={record.hash} selected={marked.text} offset={marked.offset} />}
                actions={passageActions(style !== null)}
                onAsk={askPassage}
                // The passage becomes Chat's subject with the caret in its composer (R-28): the same
                // line-to-finish ask that Ask something else… was, with nothing written yet.
                onOpenInArke={() => askPassage(ASK_ELSE)}
                // Asked only about words on disk (codex on PR 1232): a revision comes back as a
                // span of the saved chapter, so text still being saved — or refused — has none.
                {...(draftConflict || saveRefusal !== null
                  ? { held: "not saved" }
                  : saving || draft !== null
                    ? { held: "saving…" }
                    : asking
                      ? { held: "asking…" }
                      : {})}
              />
            )}
            {/* With the half open the dock's composer is where a passage is asked about (202): the
                 selection is its subject, said over the composer, and its prompts are the passage's. */}
            {selection !== null && !locked && coarse && !chatBeside && <TouchPassageAsk manuscript={manuscriptRef.current} selectionTop={selection.top} paragraph={selection.paragraph} words={countWords(selection.text)} actions={passageActions(style !== null)} held={draftConflict || saveRefusal !== null ? "not saved" : saving || draft !== null ? "saving…" : asking ? "asking…" : undefined} onClose={() => setSelection(null)} onAsk={askPassage} value={passageLine} onChange={setPassageLine} onSubmit={() => { askPassage({ ...TIGHTEN, line: passageLine.trim(), replyOnly: false }); setPassageLine(""); }} />}
            {decidedOnPage && stagedDraft !== undefined && (passageChange !== null ? (
              <PageHeldBar
                name={heldRewrite ? "Rewrite" : continueAsk === "describe" ? "Describe" : continueAsk === "dialogue" ? "Dialogue" : continuation ? "Continue" : stagedDraft.staged.proposal.summary}
                {...(rewriteEvidence ? { evidence: rewriteEvidence, retry: retryHeld, quietKeep: !scoredBody || !!rewriteAttempt?.stillCrowded || !!rewriteAttempt?.checkError } : {})}
                detail={continuationAt !== null ? `${countWords((stagedDraft.body ?? live).slice(continuationAt.start, continuationAt.end)).toLocaleString()} words` : `${editCount === 1 ? "1 edit" : `${editCount} edits`} · ${countWords(passageChange.before).toLocaleString()} → ${countWords(passageChange.after).toLocaleString()} words`}
                {...(versionControls !== undefined ? { versions: versionControls } : {})}
                refuse={{ label: continuation ? "Discard" : "Refuse all", onPress: () => { for (const id of versions.length > 0 ? versions : [stagedDraft.staged.proposal.id]) discardProposal(worldId, id); }, disabled: pending || !!busyRewrite || !!rewriteSubmission }}
                keep={{
                  label: continuation ? "Keep" : accept !== undefined && "label" in accept ? accept.label : "Accept",
                  ...(continuation ? { hint: "Tab" } : {}),
                  onPress: () => {
                    if (accept === undefined || !("onAccept" in accept)) return;
                    discardOtherVersions();
                    accept.onAccept();
                  },
                  ...(accept?.blocked !== undefined ? { blocked: accept.blocked } : pending ? { blocked: "Accepting…" } : versionWanted ? { blocked: "Asking…" } : busyRewrite || rewriteSubmission ? { blocked: "Waiting…" } : {}),
                }}
              />
            ) : (
              <PageHeldBar
                name="Draft"
                detail={`${countWords(draftAdds ?? stagedDraft.body ?? "").toLocaleString()} words`}
                refuse={{ label: "Discard", onPress: () => discardProposal(worldId, stagedDraft.staged.proposal.id), disabled: pending }}
                keep={{ label: "Keep", onPress: keepDraft, ...(pending ? { blocked: accepting !== null ? "Keeping…" : "Accepting…" } : {}) }}
              />
            ))}
            {focus && (
              <>
                {/* The one way out that shows (227g): Esc, said where the bar was. */}
                <button type="button" className="fy-ch__focusleave" onClick={leaveFocus} data-testid="chapter-focus-leave"><kbd>Esc</kbd>Leave focus</button>
                <div className="fy-ch__focusfoot" data-testid="chapter-focus-foot">
                  {wordsToday > 0 && <span>+{wordsToday.toLocaleString()} today</span>}
                  <span className="fy-ch__focustrack" role="progressbar" aria-label="Chapter goal" aria-valuemin={0} aria-valuemax={100} aria-valuenow={goalShare}><i style={{ width: `${goalShare}%` }} /></span>
                  <span>{words.toLocaleString()} / {goal.words.toLocaleString()}</span>
                </div>
              </>
            )}
            <div className="fy-ch__foot">
              <span className="fy-mono">{foot}</span>
              <span className="fy-ch__foot-push" />
              {richRefusal ? (
                <span className="fy-mono">{richRefusal.message}</span>
              ) : (
                <Button variant="ghost" disabled={locked} onClick={() => setPreferSource((source) => !source)}>
                  {preferSource ? "Rich text" : "Markdown source"}
                </Button>
              )}
            </div>
          </div>

          {view === "manuscript" && !focus && !comparing && !stagedDraft && record &&
            <ChapterInspectors key={chapter.id} world={worldId} production={prodId} chapter={chapter.id}
              hash={record.hash} saved={connection === "open" && draft === null && !saving &&
                !draftConflict && !saveRefusal ? record.body : null} />}

          {/* In the Audiobook view the side is the block's panel, then Voices (turn 188): the rest of
              the manuscript's rail is hidden there by chapter-responsive.css, not unmounted, so
              Voices keeps its speakers' notes and the narrator's dialog. */}
          <div className="fy-ch__panels">
          {/* A grouped read is confirmed in its sheet (design turn 185a): requests beside blocks and the estimate. */}
          {view === "audiobook" && audiobook.readSheet !== null && (
            <PageSheet open resetKey={audiobook.readSheet.token} title={audiobook.readSheet.title} subtitle={audiobook.readSheet.recovery?.chapter} preserveReturnFocus onClose={audiobook.readSheet.cancel} className={`fy-chapter-review-sheet${audiobook.readSheet.recovery !== null ? " fy-chapter-read-recovery" : ""}`} footer={audiobook.readSheet.recovery !== null ? <ReadSheetActions sheet={audiobook.readSheet} /> : undefined}>
              <aside className="fy-ch__side fy-ch__block-side">
                <ReadSheet sheet={audiobook.readSheet} headless footer={audiobook.readSheet.recovery === null} />
              </aside>
            </PageSheet>
          )}
          {/* The Direct sheet (design turn 184a): what the director reads, before it runs. */}
          {view === "audiobook" && audiobook.directOpen && (
            <PageSheet open title="Direct this chapter" onClose={closeChapterDirect} className="fy-chapter-review-sheet">
              <aside className="fy-ch__side fy-ch__block-side">
                <DirectSheet
                  worldId={worldId}
                  productionId={prodId}
                  chapterFile={chapter.file}
                  chapterOrder={chapter.order}
                  blocks={audiobook.rows.length}
                  reading={production.audiobook?.reading ?? "narrator"}
                  onCancel={closeChapterDirect}
                  // The proposal comes back as the dock's card, Accept and Discard on it (turn 184b):
                  // with the dock put away by default here (194), Direct opens it to show the run.
                  onDirect={(also) => {
                    if (!compact) setDock(true);
                    audiobook.direct(also);
                  }}
                />
              </aside>
            </PageSheet>
          )}
          <PageSheet open={quoteReviewOpen} title="Review unassigned quotes" subtitle={`Saved chapter · ${chapter.title}`} onClose={() => setQuoteReviewOpen(false)}>
            <QuoteReview quotes={quotesToReview} choices={record?.body === live ? pinChoices : null} onPick={(quote, pick) => {
              if (pinChoices && record?.body === live) setVoicePin(worldId, prodId, chapter.file, { ...quote, ...pick });
            }} />
          </PageSheet>
          {/* The chapter's Looks (design turn 193a): from the Audiobook head and from the rail's Voices in any view (rule 18). */}
          <LookSheet open={illustrationLookOpen} onClose={closeChapterLooks} worldId={worldId} productionId={prodId} chapterFile={chapter.file} chapterOrder={chapter.order} record={audiobookRecord.record === "unreadable" ? null : audiobookRecord.record} blockKeys={audiobook.rows.map((row) => row.block.key)} />
          {view === "audiobook" && lookToMake !== null && <NewLookSheet open onClose={() => setLookToMake(null)} worldId={worldId} productionId={prodId} chapterFile={chapter.file} chapterOrder={chapter.order} who={{ key: lookToMake.key, name: lookToMake.name, sheet: lookToMake.sheet }} line={lookToMake.line} />}
          {/* The block's panel (design turn 194, rules 11 and 12): its head, then Picture, Voice and Timing as tabs.
              Raised as a sheet, the panel's head is the sheet's (194h): one title, one close. */}
          {view === "audiobook" && (
            <ResponsiveSheet sheet={blockSheet} open={audiobook.selected !== null && hiddenBlock !== audiobook.selected} title={panelHead?.title ?? "Block"} onClose={closeBlock} className="fy-chapter-block-sheet" headless={panelHead !== null} preserveReturnFocus>
              <aside className="fy-ch__side fy-ch__block-side" hidden={hiddenBlock !== null && hiddenBlock === audiobook.selected}>
                {pictureRow !== null && panelHead !== null && (
                  <BlockPanel
                    acts={seamActs.bar}
                    lines={seamActs.lines}
                    head={panelHead}
                    tab={panelTab}
                    onTab={(tab) => {
                      setChosenTab(tab);
                      // Voice and Timing are the block's: choosing one leaves the mark for its
                      // block, rather than the mark holding the panel on Picture (codex on PR 2179).
                      if (tab !== "picture") setMarkKey(null);
                    }}
                    facts={{
                      ...(shownPicture !== undefined ? { picture: pictureStart(shownPicture) } : {}),
                      ...(panelTakes > 0 ? { voice: `v${panelTakes}` } : {}),
                    }}
                    onClose={closeBlock}
                  >
                    {{
                      picture: <BlockPicturePanel worldId={worldId} production={production} chapterFile={chapter.file} chapterOrder={chapter.order} row={pictureRow} rows={audiobook.rows} pictures={chapterPictures} record={audiobookRecord.record === "unreadable" ? null : audiobookRecord.record} {...(pictureKey !== null ? { pictureKey } : {})} />,
                      voice: <AudiobookSide {...blockPanel} />,
                      timing: timingPanel,
                    }}
                  </BlockPanel>
                )}
              </aside>
            </ResponsiveSheet>
          )}
          <ResponsiveSheet sheet={compact} open={notesOpen} title={`${called} · notes`} onClose={() => setNotesOpen(false)} className="fy-chapter-notes-sheet">
          <aside className="fy-ch__side fy-ch__notes">
            {view === "manuscript" && !compact && !emptyChapter && (
              <BriefFields synopsis={chapter.synopsis} pov={chapter.pov} when={chapter.when} goal={goal.words} goalSource={goal.source}
                characters={characters} locked={locked} onPlan={(changes) => plan(changes)} onNewCharacter={newCharacter}
                faces={speakers.flatMap((who) => (who.sheet !== undefined ? [{ id: who.sheet, name: sheetNameOf(who.sheet), face: portraitOf(who.sheet) }] : []))} />
            )}
            {view === "manuscript" && stale && (
              <p className="fy-ch__moved">overview moved · v{chapter.draftedAgainst} → v{production.story?.version}</p>
            )}
            {/* The Brief keeps the plan and After this chapter in the desktop Manuscript (SPEC-056 R-10);
                the rest moved to the Chapter view (R-5). Below 1100, and under Audiobook's rules, the
                sheet holds the column as it was. In the Chapter view it holds nothing: the view does. */}
            {view === "chapter" ? null : view === "manuscript" && !compact ? continuitySection : (
              <>
                {bookSection}
                {continuitySection}
                {voicesSection}
                {styleSection}
                {impliesSection}
                {drawsSection}
                {versionsSection}
              </>
            )}
            {compact && <section className="fy-bible__panel fy-ch__plan"><h2 className="fy-bible__paneltitle">Chapter plan</h2>
              <label>Title{locked ? <span>{chapter.title}</span> : <span className="fy-ch__plan-field"><SceneTitle title={chapter.title} label="Chapter title" onCommit={title => plan({ title })} /></span>}</label>
              <label>Synopsis{locked ? <span>{chapter.synopsis}</span> : <EditableText value={chapter.synopsis ?? ""} placeholder="What this chapter is for." className="fy-ch__plan-field" rows={2} maxLength={CHAPTER_PLAN_LIMITS.synopsis} onCommit={synopsis => plan({ synopsis: synopsis || null })} />}</label>
              <label>Point of view<select aria-label="Point of view" disabled={locked} value={chapter.pov ?? ""} onChange={event => {
                if (event.target.value === NEW_CHARACTER) { event.target.value = chapter.pov ?? ""; newCharacter(); return; }
                plan({ pov: event.target.value || null });
              }}><option value="">Not set</option>{characters.map(sheet => <option key={sheet.id} value={sheet.id}>{sheet.name}</option>)}<option value={NEW_CHARACTER}>New character…</option></select></label>
              {locked && !chapter.when ? null : <label>When{locked ? <span>{chapter.when}</span> : <EditableText value={chapter.when ?? ""} placeholder="When" className="fy-ch__plan-field" rows={1} maxLength={CHAPTER_PLAN_LIMITS.when} onCommit={when => plan({ when: when || null })} />}</label>}
              <label>Goal<GoalField goal={goal.words} goalSource={goal.source} locked={locked} onPlan={(changes) => plan(changes)} /></label>
            </section>}
          </aside>
          </ResponsiveSheet>
          </div>
        </div>
        {/* The foot line under the list and the panel (design turn 194, rule 4): the chapter's Play at
            its left, the saved state, and the counts that say what is left to do. */}
        {view === "audiobook" && (
          <div className="fy-ab__foot" data-testid="audiobook-foot">
            {stagedDraft === undefined && audiobook.footPlay}
            {stagedDraft === undefined && <span aria-hidden="true">·</span>}
            <span>{`Saved · v${record?.version ?? chapter.version} · ${words.toLocaleString()} words`}</span>
            <span className="fy-ab__foot-push" />
            {audiobook.mixRefused !== null && <span className="fy-ch__who-where--warn">{audiobook.mixRefused}</span>}
            {audiobook.note !== null && <span className="fy-ch__who-where--warn">{audiobook.note}</span>}
            {castingState?.pinRefused !== undefined && <span className="fy-ch__who-where--warn">{castingState.pinRefused}</span>}
            <span>
              {[
                `${audiobook.counts.total} block${audiobook.counts.total === 1 ? "" : "s"}`,
                `${audiobook.counts.made} made`,
                ...(audiobook.counts.stale > 0 ? [`${audiobook.counts.stale} stale`] : []),
                ...(audiobook.counts.flagged > 0 ? [`${audiobook.counts.flagged} flagged`] : []),
                // A block a seam shaped is `not read` (design turn 198c), apart from the blocks never made.
                ...(audiobook.counts.notMade - audiobook.seams.notRead > 0 ? [`${audiobook.counts.notMade - audiobook.seams.notRead} not made`] : []),
                ...(audiobook.seams.notRead > 0 ? [`${audiobook.seams.notRead} not read`] : []),
                ...(audiobook.counts.awaiting > 0 ? [`${audiobook.counts.awaiting} awaiting recording`] : []),
              ].join(" · ")}
            </span>
          </div>
        )}
        {/* Below 1100 (design turn 194, rule 15) Read and Listen are held at the foot, 44 high, in the
            place the toolbar's line gave up: the read's own control (or its price, its progress) at
            the left and Listen at the right, both the width of the room they share. */}
        {view === "audiobook" && narrowToolbar && stagedDraft === undefined && (
          <div className="fy-ab__hold" data-testid="audiobook-hold" data-wide={compact ? undefined : "true"}>
            {audiobook.headRead}
            <ListenButton worldId={worldId} production={production} chapterId={chapter.id} solid />
          </div>
        )}
      </main>

      {/* Illustrate this chapter (design turn 193h, 193j): the proposal as a sheet over the main area,
          beside the dock rather than in it. Closing keeps the proposal; the dock's status reopens it. */}
      {view === "audiobook" && illustrationSheet.open && illustration.run !== undefined && (
        <IllustrationSheet
          run={illustration.run}
          called={called}
          slug={worldSlug}
          wordsOf={(block) => {
            // A row shows the words its picture would: from its sentence to the next picture, one
            // standing or another row's (design turn 237, as the coordinator checks them).
            const record = audiobookRecord.record === "unreadable" ? null : audiobookRecord.record;
            return pictureWords(audiobook.rows.map((row) => row.block), record?.pictures, block, illustration.run?.proposal?.rows.map((row) => row.block) ?? [])?.text;
          }}
          beatOf={(block) => audiobook.rows.find((row) => row.block.key === pictureKeyParts(block).block)?.beat?.name}
          offline={connection !== "open"}
          onAccept={() => {
            illustration.accept();
            illustrationSheet.hide();
          }}
          onDiscard={() => {
            illustration.discard();
            illustrationSheet.hide();
          }}
          onSkip={illustration.skip}
          onWithout={illustration.without}
          onMakeLook={(who) => {
            if (who.sheet === undefined) {
              if (who.kind === "place") void navigate(`/w/${worldId}/locations`);
              else openChapterLooks();
              return;
            }
            // A character with a main photo has a look made here, over the proposal; a place, or a
            // character with no main photo to make a look from, is made on its own page.
            const kit = who.kind === "character" && who.sheet !== undefined ? world.referenceKits.find((candidate) => candidate.sheetId === who.sheet) : undefined;
            if (kit !== undefined && who.sheet !== undefined && mainPhotoFor(kit) !== null) {
              const record = audiobookRecord.record === "unreadable" ? null : audiobookRecord.record;
              setLookToMake({ key: who.key, name: who.name, sheet: who.sheet, line: record?.look?.characters[who.key]?.text ?? "" });
              return;
            }
            void navigate(`/w/${worldId}/${who.kind === "place" ? "locations" : "cast"}/${who.sheet}`);
          }}
          onRefresh={illustration.refresh}
          onAgain={illustration.press}
          onClose={illustrationSheet.hide}
          onLook={() => setIllustrationLookOpen(true)}
        />
      )}

      {phoneRoom && richMode && !locked && writing && stagedDraft === undefined && editorRef.current !== null && (() => {
        const live = editorRef.current;
        return (
          <HeldBar className="fy-formatbar-held">
            <FormatBar
              bold={live.isActive("bold")}
              italic={live.isActive("italic")}
              onBold={() => void live.chain().focus().toggleBold().run()}
              onItalic={() => void live.chain().focus().toggleItalic().run()}
              onMention={() => void live.chain().focus().insertContent("@").run()}
              // The menu opens only at a line's start: anywhere else the press starts a new line.
              onSlash={() => {
                const { $from, empty } = live.state.selection;
                const chain = live.chain().focus();
                if (!empty || $from.parentOffset > 0) chain.splitBlock();
                void chain.insertContent("/").run();
              }}
              onArke={() => setDock(true)}
              onHide={() => {
                setWriting(false);
                void live.commands.blur();
              }}
              onLeave={() => setWriting(false)}
            />
          </HeldBar>
        );
      })()}
      {/* Not under a passage decision, which holds the same foot (codex on PR 1814). */}
      {phone && view === "chapter" && !(stagedDraft !== undefined && passageChange !== null) && (
        // Write and Listen held at the foot of the phone's Chapter view (R-46, 227n).
        <HeldBar className="fy-chov-held">
          {/* With takes to hear, Listen is the press and Write beside it (227m); without, Write is. */}
          <Button variant={audiobook.counts.made > 0 ? "secondary" : "primary"} onClick={() => chooseView("manuscript")}>Write</Button>
          {audiobook.counts.made > 0 ? <ListenButton worldId={worldId} production={production} chapterId={chapter.id} className="fy-chov-listen" solid /> : pageReadControl}
        </HeldBar>
      )}
      {chapterExportOpen && <AudiobookExportSheet worldId={worldId} production={production} chapterId={chapter.id} onClose={closeChapterExport} onReviewChapters={() => { closeChapterExport(); navigate(`/w/${worldId}/p/${prodId}/story/chapters`); }} onReadRemaining={audiobook.readRemaining} />}
      {compact && !(heldRewrite && decidedOnPage) && view !== "timing" && stagedDraft !== undefined && passageChange !== null && <HeldBar className="fy-passage-decision"><span>{keptCount} of {editCount} kept</span>{versionControls !== undefined && (
        // Versions on a phone too (codex on PR 1807): the way between them, Another version at the
        // newest, and the same keeping.
        <span className="fy-pageheld__versions" data-testid="compact-versions">
          <button type="button" className="fy-ch__wbtn" aria-label="Previous version" disabled={versionControls.at === 0} onClick={versionControls.onPrevious}><ChevronLeft size={14} /></button>
          <span className="fy-mono">{versionControls.asking ? "asking…" : `${versionControls.at + 1} of ${versionControls.count}`}</span>
          <button type="button" className="fy-ch__wbtn" aria-label={versionControls.at === versionControls.count - 1 ? "Another version" : "Next version"}
            disabled={versionControls.asking || (versionControls.at === versionControls.count - 1 && versionControls.count >= versionControls.max)} onClick={versionControls.onNext}><ChevronRight size={14} /></button>
          {versionControls.note !== undefined && <span className="fy-pageheld__note">{versionControls.note}</span>}
        </span>
      )}<StagedDecision worldId={worldId} subject={chapterLabel} staged={stagedDraft.staged} {...(accept !== undefined ? { accept: versionWanted && accept.blocked === undefined ? { ...accept, blocked: "Asking…" } : "onAccept" in accept ? { ...accept, onAccept: (signature?: string) => { discardOtherVersions(); accept.onAccept(signature); } } : accept } : {})} /></HeldBar>}
      {view !== "timing" && (globalChat ? (
        // The app's Chat shows this thread (SPEC-056 R-42); mounted here, unseen, it carries the
        // chapter's subject, prompts and asks the way Bench's does.
        <div hidden>{dockConversation}</div>
      ) : (
        <ResponsiveSheet sheet={compact || !dock} open={compact && dock} modeless={half} title={dockTitle} onClose={() => setDock(false)} className="fy-season-arke-sheet">
          {dockConversation}
        </ResponsiveSheet>
      ))}
      {view !== "timing" && !globalChat && ((compact && !foldedAudiobook && !(half && dock)) || (!dock && !toolbarDock)) && (
        <button type="button" className={phone ? "fy-season-arke" : "fy-sw__rail fy-season-arke-rail"} aria-label="Open Arke" title="Pin the assistant back" onClick={() => setDock(true)}>
          {compact ? <Sparkle size={16} /> : <span className="fy-sw__rail-dot" aria-hidden="true" />}
          <span className="fy-sw__rail-label">{phone ? "Arke" : "Ask Arke"}</span>
          <span className="fy-sw__rail-pin"><Pin size={13} /></span>
        </button>
      )}
    </div>
  );
}

/**
 * Read the chapter, one outline press with its play mark (126a). A cast chapter's voiced read is
 * the press's menu (design turn 192) rather than a second grey button beside it: two presses of
 * the same weight made the head ask which, every time, for a choice made once.
 */
function ReadPress({ read, voiced }: { read: PageRead; voiced: PageRead | null }) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  return (
    <span className="fy-ch__readpress" ref={menu}>
      <Button variant="outline" aria-label="Read the chapter" onClick={read.begin}>
        <Play size={13} />
        <span className="fy-ch__readlabel">Read the chapter</span>
      </Button>
      {voiced !== null && (
        <Button variant="outline" size="icon" aria-label="More ways to read" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((was) => !was)}>
          <ChevronDown size={14} />
        </Button>
      )}
      {voiced !== null && open && (
        <span className="fy-ch__readmenu" role="menu">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              voiced.begin();
            }}
          >
            Voiced
          </button>
        </span>
      )}
    </span>
  );
}

/** The touch bar preserves the native selection and its handles; only Close dismisses its subject. */
function TouchPassageAsk({ manuscript, selectionTop, paragraph, words, actions, held, onClose, onAsk, value, onChange, onSubmit }: {
  manuscript: HTMLElement | null; selectionTop: number; paragraph: number | null; words: number; actions: readonly PassageAction[]; held?: string;
  onClose: () => void; onAsk: (action: PassageAction) => void; value: string; onChange: (value: string) => void; onSubmit: () => void;
}) {
  const phone = usePhone();
  const bar = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState<number | null>(null);
  const [reserve, setReserve] = useState(0);
  const anchorId = useId();
  useLayoutEffect(() => {
    if (!phone || !manuscript) return;
    const panel = document.querySelector<HTMLElement>(".fy-passage-ask");
    const page = manuscript.closest<HTMLElement>(".fy-sw");
    if (!panel || !page) return;
    // Raising the keyboard-aware bar must not leave the native selection behind it.
    const reveal = () => {
      const selection = window.getSelection?.();
      const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
      const source = manuscript.querySelector(".fy-ch__source");
      if (!source && (!range || !manuscript.contains(range.commonAncestorContainer) || !range.getBoundingClientRect)) return;
      const bottom = source ? manuscript.getBoundingClientRect().top + selectionTop + 22 : range!.getBoundingClientRect().bottom;
      const hidden = bottom - panel.getBoundingClientRect().top + 16;
      if (hidden > 0) page.scrollTop += hidden;
    };
    reveal();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(reveal);
    observer?.observe(panel);
    return () => observer?.disconnect();
  }, [phone, manuscript, paragraph, words, selectionTop]);

  useLayoutEffect(() => {
    if (phone || !manuscript || !bar.current || paragraph === null) { setTop(null); return; }
    const block = manuscript.querySelector<HTMLElement>(`.fy-rme__doc > :nth-child(${paragraph})`);
    const source = manuscript.querySelector<HTMLTextAreaElement>(".fy-ch__source");
    if (!block && !source) { setTop(null); return; }
    // Style outside ProseMirror's document. Mutating a paragraph makes its DOM observer
    // replace that node, collapsing the native selection and invalidating its coordinates.
    manuscript.dataset.touchAsk = anchorId;
    const measure = () => {
      const current = manuscript.querySelector<HTMLElement>(`.fy-rme__doc > :nth-child(${paragraph})`);
      if (!bar.current) return;
      setReserve(bar.current.getBoundingClientRect().height + 40);
      // The source mirror captures a textarea selection; it has no native DOM Range.
      setTop(current ? current.getBoundingClientRect().bottom - manuscript.getBoundingClientRect().top + 20 : selectionTop + 42);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(bar.current); window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); delete manuscript.dataset.touchAsk; };
  }, [phone, manuscript, paragraph, words, anchorId, selectionTop]);
  return <div ref={bar} style={top === null ? undefined : { position: "absolute", top, left: 0, right: 0 }} className="fy-passage-anchor">{!phone && reserve > 0 && <style>{`[data-touch-ask="${anchorId}"] .fy-rme__doc > :nth-child(${paragraph}), [data-touch-ask="${anchorId}"] .fy-ch__source { margin-bottom: ${reserve}px; }`}</style>}<HeldBar className="fy-passage-ask">
    <header><Sparkle size={16} /><strong>About this passage</strong><span>{words} words · paragraph {paragraph ?? "—"}</span><button type="button" aria-label="Close passage" onClick={onClose}><X size={18} /></button></header>
    <div className="fy-passage-prompts">{actions.filter(action => !action.draft).sort((a,b) => (["tighten","style","simplify"].includes(a.id) ? ["tighten","style","simplify"].indexOf(a.id) : 99) - (["tighten","style","simplify"].includes(b.id) ? ["tighten","style","simplify"].indexOf(b.id) : 99)).map(action => <button key={action.id} type="button" disabled={held !== undefined} onMouseDown={event => event.preventDefault()} onClick={() => onAsk(action)}>{action.id === "tighten" ? "Tighten this" : action.id === "style" ? "Hold it against the style" : action.id === "simplify" ? "Say it plainer" : action.label}</button>)}</div>
    <Composer value={value} onChange={onChange} onSubmit={onSubmit} onDictate={line => onChange(value ? `${value} ${line}` : line)} placeholder="Ask about this passage…" disabledReason={held} />
  </HeldBar></div>;
}
