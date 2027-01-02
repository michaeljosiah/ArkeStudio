import { usePictureReview } from "../lib/editor-picture-review.js";
import { PictureReviewBar } from "./editor-picture-review-bar.js";
import { RoughCutStart } from "./rough-cut-start.js";
import { SceneLayoutReview } from "./editor-scene-layout.js";
import { isPictureAppearanceCommand } from "@arke-studio/contracts";
import { pointerIsTouch } from "./editor-gesture.js";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import {
  CLIP_DEFAULT_SEC,
  buildRenderPlan,
  deriveCut,
  syncRepairFrame,
  syncRepairReading,
  topviewReturnReview,
  MEDIA_CANVAS_HEADROOM_SEC,
  type MediaDestination,
  productionFrameRate,
  productionShape,
  type ProductionTimeline,
  type RenderAudioItem,
  resolvePictureTimeline,
  previewEditorRequest,
  editorRequestStaleness,
  timelineSourceFingerprint,
  storyTimelineFingerprint,
  type FrameRate,
  type ResolvedPictureCut,
  type TimelineChangeHistoryEntry,
  type Shot,
  type Take,
  type TimelineClipId,
  type TimelineLibraryItem,
  type TimelineCommand,
  type TimelineClipCommand,
  type TimelineTrackId,
  basePictureTrack,
  isAssemblyEntry,
  trackEndFrame,
  mediaPlacementCommands,
  newAudioTrack,
  orderedTrackClips,
  secondsToFrames,
  sourceLengthFramesFor,
  storyOrderDrift,
  ulid,
  AUDIO_TRACK_KINDS,
  cueAtSec,
  type ArtifactSidecar,
  orderedShots,
  rippledEdit,
  effectPresetDefinition,
  defaultExportPreset,
  PRESETS,
  TEXT_SET_MAX_CLIPS,
  textAddCommands,
  type TimelineClip,
} from "@arke-studio/contracts";
import { Button } from "../components/ui.js";
import {
  AudioPlus,
  ChevronLeft,
  ChevronRight,
  FramePrevious,
  FrameNext,
  Collapse,
  Copy,
  Download,
  Duck,
  Film,
  Hand,
  Help,
  Minus,
  MusicMark,
  Play,
  Plus,
  Pointer,
  RotateCcw,
  RotateCw,
  Scissors,
  Snap,
  Sparkle,
  SplitMark,
  Tag,
  Trash,
  TypeMark,
  Upload,
} from "../components/icons.js";
import { EDITOR_KEYS, EditorDialog } from "../components/editor-dialog.js";
import { ProductionConversation, type DockAsk } from "../components/conversation.js";
import { useGlobalChat } from "../components/global-chat-context.js";
import { mediaUrl } from "../lib/media.js";
import { runtimeSeconds, seconds } from "../lib/format.js";
import { artifactDisplayName, artifactsForProduction, linkNameResolver } from "../lib/artifact-view.js";
import {
  useProduction,
} from "../lib/selectors.js";
import { spineSpans } from "../lib/cut-playback.js";
import { planSpans } from "../lib/plan-playback.js";
import { editorTimeline } from "../lib/editor-timeline.js";
import {
  PictureTrack,
  pictureClipViews,
  type EditorTool,
} from "./editor-timeline.js";
import { dialogueLabels, TypedTrackRows, type TrackDrop } from "./editor-audio.js";
import { fileKindsFromTransfer, snapCandidates, type DroppedKind } from "../lib/clip-gesture.js";
import { SubtitleTrackRow, subtitleTracksOf } from "./editor-subtitles.js";
import { EditorRequestCards } from "./editor-requests.js";
import { RemoveMusicStatus } from "./editor-remove-music.js";
import { usePlanAudio } from "../lib/plan-audio.js";
import { CutScore } from "./editor-score.js";
import { CutLoopControl } from "./editor-loop.js";
import { TransitionProvider, TransitionLibrary, TransitionInspector, TransitionTouchJoins, TransitionPhoneNavigation } from "./editor-transitions.js";
import { useMediaQuery } from "../lib/media-query.js";
import { isTransitionCommand, type TransitionPair } from "@arke-studio/contracts";
import { cutChecks } from "@arke-studio/contracts";
import { CutChecks } from "../components/cut-checks.js";
import { useTransitionReview } from "../lib/editor-transition-review.js";
import { TransitionReviewBar } from "./editor-transition-review-bar.js";
import {
  moveTimelineHistory,
  moveTimelinePictureClip,
  sendTimelineAssemble,
  sendTimelineCommands,
  decideEditorRequest,
  sendTimelineTranscribe,
  importEditorMedia,
  useStore,
  subscribeQueueResults,
  borrowArtifacts,
  borrowTakes,
  subscribeTimelineRefusals,
  sendSpineCommand,
  useSpineAskPending,
} from "../lib/store.js";
import { sectionsFromScenes, songCommand, wantsSong } from "../lib/song.js";
import { SongSectionsNotice } from "./song-sections-notice.js";
import { storyShotCount } from "./production-story.js";
import { type PendingImport, type LibraryFilter, type LibraryRequest, ArtifactPanel, AddToLibraryDialog, LIBRARY_DRAWER_QUERY } from "./editor-library.js";
import { seekDrag, CutScrubber, LANE_GUTTER_PX, LANE_PRESS_OWNERS, CutPlayhead, useCutTransport } from "./editor-transport.js";
import { CutTitle, EpisodePanel, SceneCaps, SceneGhosts, ScenePanel, SceneStrip, clock, cutEpisodes, cutScenes, sceneFacts, sceneNeighbours, useSceneRange, useSceneWindow } from "./cut-scenes.js";
import { TakeTimingPreview } from "./editor-take-timing.js";
import { playFrom } from "../lib/viewer-range.js";
import { CutPreview } from "./editor-preview.js";
import { SpineCutTrack, EmptyEditorTrack, NewLaneStrip, SceneBands } from "./editor-tracks.js";
import { type CutSelection, CutInspector } from "./editor-inspector.js";
import { ExportSheet, exportViewFor } from "./editor-export.js";
import { firstAssemblyScene } from "../lib/film-delivery.js";
import { FrameScanSheet } from "./editor-frame-scan.js";
import { ABSENT_TIMELINE, useRenderPlan } from "./editor-plan.js";
import { CutTouchContext, EditorSheetSlot, LaneSheet, cutTime, useCutLayout, useTouchLanes } from "./editor-responsive.js";
import { PageSheet } from "../components/page-sheet.js";
import { Grid2x2, More, Pause, SplitMark as Columns, Trash as Trash2, RotateCcw as Undo2, RotateCw as Redo2 } from "../components/icons.js";
import { isRemoteSession } from "../lib/remote-session.js";
import { EffectLibrary } from "./editor-effect-library.js";
import { EffectTrackRows } from "./editor-effect-tracks.js";
import { EditorPanelTabs } from "./editor-panel-tabs.js";
import { EffectPanel } from "./editor-effect-panel.js";
import { useHumanEffectDraft } from "./editor-effect-draft.js";
import { useEffectProposalReview } from "./editor-effect-review.js";
import { effectReviewCommandIntent } from "../lib/editor-effect-review-authoring.js";
import { useEffectReviewProjection } from "./editor-effect-review-projection.js";
import { EffectReviewBar } from "./editor-effect-review-bar.js";
import { EffectArrangementDialog } from "./editor-effect-arrangement.js";
import { useEffectReviewPosition } from "./editor-effect-review-position.js";
import { cutViewerPlan, useTextDraft } from "../lib/editor-text-draft.js";
import type { TextInspectorContext } from "./editor-text-inspector.js";

function focusFirstControl(pane: HTMLElement | null): void {
  pane?.querySelector<HTMLElement>("button:not(:disabled), input:not(:disabled), [href], [tabindex='0']")?.focus();
}

function editorMediaMatches(query: string): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(query).matches;
}

/** True when a key press belongs to a text field rather than the editor (SPEC-039 R-17). */
/** A focused button or link owns Space (round five): its native activation, not the transport. */
function interactiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.closest("button, a[href], [role='button'], summary") !== null;
}

function typingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/** The newest Undo entry that is one of Arke's assemblies (R-46): its label names the scene, its notes say what it did. */
function assemblyEntry(timeline: ProductionTimeline): { entry: TimelineChangeHistoryEntry; index: number } | null {
  // The newest assembly still on the undo stack, however many edits followed it: the banner
  // stays until it is hidden or the assembly itself is undone.
  for (let index = timeline.history.undo.length - 1; index >= 0; index -= 1) {
    const entry = timeline.history.undo[index]!;
    if (isAssemblyEntry(entry)) return { entry, index };
  }
  return null;
}

/**
 * Whether desktop files are being dragged over the window, and what they say they are (issue
 * 1035). Read at the document so the whole Cut becomes a target the moment a file leaves
 * Explorer over it, not only the lane the pointer happens to cross. Enter and leave are counted
 * because every element on the way fires its own pair; a drag that ends outside the window
 * fires nothing at all, so a quiet spell with no dragover clears it too.
 */
function useFileDrag(): DroppedKind[] | null {
  const [kinds, setKinds] = useState<DroppedKind[] | null>(null);
  useEffect(() => {
    let depth = 0;
    let quiet: ReturnType<typeof setTimeout> | null = null;
    const clear = () => {
      depth = 0;
      if (quiet !== null) clearTimeout(quiet);
      quiet = null;
      setKinds(null);
    };
    const arm = () => {
      if (quiet !== null) clearTimeout(quiet);
      quiet = setTimeout(clear, 800);
    };
    const kindsOf = (event: Event): DroppedKind[] => {
      const transfer = (event as DragEvent).dataTransfer;
      return transfer ? fileKindsFromTransfer(transfer) : [];
    };
    const onEnter = (event: Event) => {
      const found = kindsOf(event);
      if (found.length === 0) return;
      depth += 1;
      setKinds((current) => (current !== null && current.join() === found.join() ? current : found));
      arm();
    };
    const onOver = (event: Event) => {
      if (kindsOf(event).length > 0) arm();
    };
    const onLeave = () => {
      if (depth > 0) depth -= 1;
      if (depth === 0) clear();
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", clear);
    window.addEventListener("dragend", clear);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", clear);
      window.removeEventListener("dragend", clear);
      if (quiet !== null) clearTimeout(quiet);
    };
  }, []);
  return kinds;
}

/**
 * A visual novel has no cut (turn 174): its scenes are read as beats, and its preview and package
 * are the branch map's. Clips left from an interactive movie would be trimmed here to no effect,
 * so the address goes to the branch map (codex round 15). A component of its own, so the editor's
 * hooks never run behind an early return.
 */
/**
 * The Arke dock's line before any message. Once Arke has staged a request for this cut, its card
 * sits right below, so the line invites the next change rather than saying nothing was written.
 */
export const arkeEmptyLine = (requests: number) => requests > 0
  ? "Ask Arke for another change to the cut."
  : "Nothing written with Arke about this cut yet. Ask for a change and Arke stages it as a request you accept or reject.";

/**
 * The master track placed on a saved timeline (issue 3086): from 0:00 for the song's whole
 * measured length, on a Music track that is free there — a new one when none is — and in the
 * record's Library like any placed file. One batch, so one revision and one Undo.
 */
export function songPlacementCommands(timeline: ProductionTimeline, master: ArtifactSidecar, durationFrames: number, clipId: TimelineClipId): TimelineClipCommand[] {
  const frames = Math.max(1, durationFrames);
  const commands: TimelineClipCommand[] = [];
  if (!timeline.library.some(item => item.kind === "artifact" && item.artifactId === master.id)) {
    commands.push({ kind: "add-to-library", items: [{ kind: "artifact", artifactId: master.id }] });
  }
  // A muted Music track would take the song and play none of it.
  let trackId = [...timeline.tracks].sort((a, b) => a.order - b.order)
    .find(track => track.kind === "music" && !track.muted && !track.clips.some(clip => clip.startFrame < frames))?.id;
  if (trackId === undefined) {
    let number = 1;
    const idFor = (n: number): TimelineTrackId => (n === 1 ? "tr_music" : `tr_music-${n}`);
    while (timeline.tracks.some(track => track.id === idFor(number))) number++;
    trackId = idFor(number);
    commands.push({ kind: "add-track", trackId, trackKind: "music", name: number === 1 ? "Music" : `Music ${number}` });
  }
  commands.push({ kind: "place", trackId, clip: { id: clipId, startFrame: 0, durationFrames: frames, sourceInFrames: 0,
    source: { kind: "artifact", artifactId: master.id, label: master.file.split("/").pop() ?? master.file }, gainDb: 0, role: "music" } });
  return commands;
}

/**
 * What a rippled edit in a scene did to the film (design turn 293d): the scenes after it, how far
 * they moved, and the film's length now. "Scenes 5–7 move up 1.4 s · film 4:27".
 */
export function rippleLine(note: { deltaFrames: number; scenes: readonly number[] }, frameRate: FrameRate, filmSec: number): string {
  const numbers = [...note.scenes].sort((a, b) => a - b);
  const run = numbers.every((n, index) => index === 0 || n === numbers[index - 1]! + 1);
  const which = numbers.length === 0 ? null : numbers.length === 1 ? `Scene ${numbers[0]}`
    : run ? `Scenes ${numbers[0]}–${numbers[numbers.length - 1]}` : `Scenes ${numbers.join(", ")}`;
  const frames = Math.abs(note.deltaFrames);
  // A few frames are said as frames: a tenth of a second rounds them away.
  const by = frames * 10 < frameRate ? `${frames} frame${frames === 1 ? "" : "s"}` : `${(frames / frameRate).toFixed(1)} s`;
  const film = `film ${clock(filmSec)}`;
  return which === null ? film : `${which} ${numbers.length === 1 ? "moves" : "move"} ${note.deltaFrames < 0 ? "up" : "back"} ${by} · ${film}`;
}

export function CutScreen() {
  const { worldId, prodId } = useParams();
  const { production } = useProduction(worldId, prodId);
  if (production && productionShape(production.meta).playsAsBeats) return <Navigate to={`/w/${worldId}/p/${prodId}/branch-map`} replace />;
  return <CutEditorScreen />;
}

function CutEditorScreen() {
  const navigate = useNavigate();
  const { phone, compact } = useCutLayout();
  const portraitPhone = useMediaQuery("(max-width: 599px) and (orientation: portrait)");
  const remote = isRemoteSession();
  const [arkeOpen, setArkeOpen] = useState(false);
  const [laneOpen, setLaneOpen] = useState<TimelineTrackId | null>(null);
  const [addLaneOpen, setAddLaneOpen] = useState(false);
  const { worldId, prodId } = useParams();
  const { connection, state: studio } = useStore();
  const worlds = studio?.worlds ?? [];
  const { world, production } = useProduction(worldId, prodId);
  const effectReview = useEffectProposalReview(worldId, prodId);
  const transitionReview = useTransitionReview(worldId, production);
  const pictureReview = usePictureReview(worldId, production);
  const [arrangementOpen, setArrangementOpen] = useState(false);
  const [effectAsk, setEffectAsk] = useState<DockAsk | null>(null);
  useEffect(() => { setArrangementOpen(false); setEffectAsk(null); }, [worldId, prodId]);
  const timelineState = production?.timeline ?? ABSENT_TIMELINE;
  const frameRate: FrameRate = production ? productionFrameRate(production.meta) : 24;
  /*
   * The record the editor edits (`lib/editor-timeline.ts`): the saved timeline, or — until the
   * first write saves one — the fold that write will make, projected in memory so a legacy
   * placement is already a typed clip with the id the fold reserves for it (issue 1159). Null
   * for a song not yet opened on the timeline (SPEC-037 A-12) and for an invalid record.
   *
   * Memoised on the snapshot and the catalog it is made from, because the plan, the preview's
   * spans and the monitor mix are keyed on its identity: re-seeding it on the transport's clock
   * would rebuild all three four times a second (issue 1158). The seed can refuse — a story
   * order that repeats a shot — and the refusal is the timeline's error, stated below by name.
   */
  const worldArtifacts = world?.artifacts;
  const edited = useMemo((): { timeline: ProductionTimeline | null; dropped: string[]; error: string | null } => {
    if (!production) return { timeline: null, dropped: [], error: null };
    try {
      return { ...editorTimeline(production, production.timeline ?? ABSENT_TIMELINE, worldArtifacts ?? []), error: null };
    } catch (error) {
      return { timeline: null, dropped: [], error: error instanceof Error ? error.message : String(error) };
    }
  }, [production, worldArtifacts]);
  const editableTimeline = edited.timeline;
  // The cut's own checks (design turn 288d), read from the record the editor holds: nothing is decoded.
  const cutCheckItems = useMemo(
    () => (production && editableTimeline ? cutChecks({ production, timeline: editableTimeline, artifacts: worldArtifacts ?? [] }) : []),
    [production, editableTimeline, worldArtifacts],
  );
  let cut: ResolvedPictureCut | null = null;
  let timelineError: string | null = edited.error;
  if (production && timelineError === null) {
    try {
      if (timelineState.status === "invalid") throw new Error(timelineState.message);
      // The song clock derives its picture until its timeline is saved (SPEC-037 §2.3); from then
      // on it reads the saved order like every other production, with the master as a Music clip.
      cut =
        editableTimeline === null
          ? deriveCut(production)
          : resolvePictureTimeline(production, { status: "ready", timeline: editableTimeline }, world?.artifacts ?? []);
    } catch (error) {
      timelineError = error instanceof Error ? error.message : String(error);
    }
  }
  // One Cut, two clocks (80a): the story orders the picture until a spine exists, and then the
  // song does — until the saved timeline owns both. Exports already chose this way; a Cut tab
  // that did not would state a different film from the screen next to it.
  const view = exportViewFor(world, production);
  const spineCut = timelineError === null && view.kind === "spine" && timelineState.status !== "ready" ? view.cut : null;
  /** The measured master, which is what a music-timed first assembly is cut against. */
  const masterDurationSec = view.kind === "spine" ? view.cut.trackDurationSec : view.kind === "silent" ? view.durationSec : null;
  const slug = world?.meta.slug;
  const [watchToken, setWatchToken] = useState(0);
  const [animaticFor, setAnimaticFor] = useState<string | null>(null);
  const [selected, setSelected] = useState<CutSelection | null>(null);
  const [selectedTransition, setSelectedTransition] = useState<TransitionPair | null>(null);
  useEffect(() => { setSelectedTransition(null); }, [worldId, prodId]);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [transitionBatchOpen, setTransitionBatchOpen] = useState(false);
  const [sceneLabels, setSceneLabels] = useState<boolean | null>(null);
  const showScenes = sceneLabels ?? compact;
  const [importing, setImporting] = useState(false);
  const importRequest = useRef<string | null>(null);
  /** Dropped files, listed in the Library as rows until they are real (issue 1035). */
  const [pendingImports, setPendingImports] = useState<PendingImport[]>([]);
  const fileKinds = useFileDrag();
  useEffect(() => {
    importRequest.current = null; setImporting(false); setPendingImports([]);
    return subscribeQueueResults(result => {
      // A file that landed is a row of its own now; only the ones that did not keep their rows
      // and their reasons. A refusal of the whole request names every file.
      setPendingImports(current => current.flatMap(pending => {
        if (pending.requestId !== result.requestId) return [pending];
        if (result.failures.length === 0) return [];
        const whole = result.disposition === "rejected" && result.failures.length === 1 && pending.files.length > 1;
        if (whole) return [{ ...pending, failures: pending.files.map((_, index) => ({ index, reason: result.failures[0]!.reason })) }];
        const kept = result.failures.flatMap(failure => {
          const file = pending.files[failure.index];
          return file === undefined ? [] : [{ file, reason: failure.reason }];
        });
        return kept.length === 0 ? [] : [{ ...pending, files: kept.map(entry => entry.file), failures: kept.map((entry, index) => ({ index, reason: entry.reason })) }];
      }));
      if (result.requestId !== importRequest.current) return;
      importRequest.current = null; setImporting(false);
      setTimelineCommandError(result.failures.length ? result.failures.map(failure => failure.reason).join(" ") : null);
    });
  }, [worldId, prodId]);
  useEffect(() => {
    if (connection === "open" || importRequest.current === null) return;
    importRequest.current = null; setImporting(false);
    setPendingImports(current => current.map(pending => pending.failures === null
      ? { ...pending, failures: pending.files.map((_, index) => ({ index, reason: "connection lost" })) } : pending));
    setTimelineCommandError("Connection lost during import. Reconnect and check the Library before importing again.");
  }, [connection]);
  const [rightOpen, setRightOpen] = useState(false);
  const [tool, setTool] = useState<EditorTool>("select");
  const [snap, setSnap] = useState(true);
  /** Timeline zoom (R-19c): a view scale on the canvas, 1× to 4× in halves; never written. */
  const [zoom, setZoom] = useState(phone ? Math.max(1, 6 * 346 / Math.max(1, (typeof window === "undefined" ? 390 : window.innerWidth) - 44)) : compact ? 2.4 : 1);
  const [keysOpen, setKeysOpen] = useState(false);
  const [reviewLayout, setReviewLayout] = useState<{ sceneId: string; again: boolean } | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  /** The scene the workspace's Generate handed off (R-44): assembled once as the editor opens. */
  const assembleSceneId = searchParams.get("assemble");
  const assembled = useRef<string | null>(null);
  const preparingAssembly = searchParams.has("prepareAssembly");
  const assemblyScene = useMemo(() => preparingAssembly && production && !edited.error && !editableTimeline?.tracks.some(track => track.clips.length > 0)
    ? firstAssemblyScene(production) : null, [preparingAssembly, production, editableTimeline, edited.error]);
  const finishPreparation = (sceneId?: string) => setSearchParams(params => {
    params.delete("prepareAssembly");
    if (sceneId) {
      assembled.current = null;
      params.set("assemble", sceneId);
    }
    return params;
  }, { replace: true });
  /** A clip just placed: selected once the snapshot carries it, forgotten if the write is refused. */
  const pendingSelect = useRef<TimelineClipId | null>(null);
  /** A title Add text just placed: once selected, its Words field takes focus with its words selected (R-29). */
  const pendingWords = useRef<TimelineClipId | null>(null);
  const [focusWords, setFocusWords] = useState<{ clipId: string; serial: number } | null>(null);
  /**
   * The text field whose commit is in flight, and the titles it was typed for, so a refusal of it
   * shows under that field (rule 13) — and on the refusal line instead once those titles are no
   * longer the ones in the Inspector, where a clause would sit under another title's field.
   */
  const textCommit = useRef<{ field: string; selection: string } | null>(null);
  const textSelection = useRef("");
  const [textCommitRefusal, setTextCommitRefusal] = useState<{ field: string; reason: string } | null>(null);
  /** On a phone the typeface list takes the text sheet, with a way back (277k). */
  const [typefaceList, setTypefaceList] = useState(false);
  const previewWrapRef = useRef<HTMLDivElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  /** The Exports route lands here with the sheet up (R-1, T-5); the query is spent on arrival. */
  const [exportOpen, setExportOpen] = useState(() => searchParams.get("export") !== null);
  /** Where a frame scan opens, the playhead when it was asked for; null while none is open. */
  const [scanFrom, setScanFrom] = useState<number | null>(null);
  // Publish's Create edition asks for the playable edition itself, not the film's options above it.
  const [exportPlayable, setExportPlayable] = useState(() => searchParams.get("export") === "playable");
  const [noticeHidden, setNoticeHidden] = useState<string | null>(null);
  /** The production whose sections offer was put away (issue 3100); its own state, so hiding an assembly does not bring it back. */
  const [sectionsHidden, setSectionsHidden] = useState<string | null>(null);
  const [didOpen, setDidOpen] = useState(false);  /** The Audio route lands here with the Library on its audio (R-1); nothing else reads the query. */
  const libraryFilter: LibraryFilter = searchParams.get("library") === "audio" ? "audio" : "all";
  // The Audio address lands with the Library up (R-1): below 1200px it is a drawer that would otherwise stay shut.
  useEffect(() => {
    if (libraryFilter === "audio") setLibraryOpen(true);
    // Once, on arrival: the drawer is the person's to close afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /**
   * Choose the song's Library on Audio, asked once per press (issue 3088), over the world's files:
   * the song is usually a world upload, which This production does not list (issue 3095). The
   * Dashboard's card arrives by the Audio address and asks the same while there is no song.
   */
  const [libraryAsk, setLibraryAsk] = useState<LibraryRequest | null>(
    () => (libraryFilter === "audio" && production && wantsSong(production) ? { filter: "audio", serial: 1, worldFiles: true } : null));
  /** A Use as the song press still out (issue 3088); the store holds it until it is answered. */
  const songPending = useSpineAskPending(worldId, prodId);
  const [detailTab, setDetailTab] = useState<"inspector" | "arke">("inspector");
  /*
   * Arke, wherever the Cut asks for it (issue 3096). With the app's Builder Chat the conversation
   * lives in that panel, and the Arke tab's column held one button that opened the chat and then
   * sat empty beside it, squeezing the Cut. So every way in opens the chat and the column stays
   * the Inspector. The Arke panel stays mounted, hidden: it is what hands this Cut's conversation —
   * its subject and its request cards — to the chat. Without the shared chat, Arke is the panel.
   */
  const globalChat = useGlobalChat();
  const showArke = (inPanel: () => void) => {
    if (!globalChat) { inPanel(); return; }
    setDetailTab("inspector");
    globalChat.open();
  };
  const arkePanel = () => { setDetailTab("arke"); if (compact) setArkeOpen(true); else setRightOpen(true); };
  const [draft, setDraft] = useState<ProductionTimeline | null>(null);
  const [scrubFrame, setScrubFrame] = useState<number | null>(null);
  /** Which of Arke's pending requests is drawn as a ghost (SPEC-039 R-33); local view state. */
  const [ghostRequestId, setGhostRequestId] = useState<string | null>(null);
  /**
   * Which language is viewed (SPEC-038 R-26): local view state. Unchosen shows the first track;
   * null is a choice too — none — and stays none rather than falling back to the first track
   * (round three).
   */
  const [subtitleChoice, setSubtitleChoice] = useState<TimelineTrackId | null | undefined>(undefined);
  const subtitleTracks = timelineState.status === "ready" ? subtitleTracksOf(timelineState.timeline) : [];
  const subtitleView: TimelineTrackId | null =
    subtitleChoice === null
      ? null
      : subtitleChoice !== undefined && subtitleTracks.some((track) => track.id === subtitleChoice)
        ? subtitleChoice
        : (subtitleTracks[0]?.id ?? null);
  const libraryToggleRef = useRef<HTMLButtonElement>(null);
  const libraryPanelRef = useRef<HTMLElement>(null);
  const rightToggleRef = useRef<HTMLButtonElement>(null);
  const rightPanelRef = useRef<HTMLElement>(null);
  const [timelineCommandError, setTimelineCommandError] = useState<string | null>(null);
  /*
   * One command in flight at a time (SPEC-037 R-18). Every command carries the revision it was
   * rendered against, so two quick presses would both name the same revision and the second
   * would be refused as stale: the edit a person made twice would land once, silently. The gate
   * lifts when the snapshot's revision moves, when a refusal arrives, or after a bounded wait in
   * case neither ever does.
   */
  const [inFlight, setInFlight] = useState<{ revision: number | null; since: number; patient?: boolean; history?: "undo" | "redo" } | null>(null);
  useEffect(
    () => {
      setTimelineCommandError(null);
      setInFlight(null);
      return subscribeTimelineRefusals((event) => {
        if (event.worldId === worldId && event.productionId === prodId) {
          // A text field's commit refused anyway (a race with another change) is shown under the
          // field that sent it, in one clause, not as the editor's refusal line.
          const sent = textCommit.current;
          textCommit.current = null;
          if (sent !== null && sent.selection === textSelection.current) setTextCommitRefusal({ field: sent.field, reason: event.reason });
          else setTimelineCommandError(event.reason);
          setInFlight(null);
        }
      });
    },
    [worldId, prodId],
  );
  useEffect(() => {
    if (!libraryOpen && !rightOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (document.querySelector(".fy-clipmenu, dialog[open]")) return;
      if (libraryOpen && editorMediaMatches(LIBRARY_DRAWER_QUERY)) {
        setLibraryOpen(false);
        queueMicrotask(() => libraryToggleRef.current?.focus());
      } else if (rightOpen && editorMediaMatches("(max-width: 899px)")) {
        setRightOpen(false);
        queueMicrotask(() => rightToggleRef.current?.focus());
      } else {
        return;
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [libraryOpen, rightOpen]);
  /*
   * A production with no story is the clips (issue 453), so they are the clock.
   *
   * Gated on the same `scene-order` the Exports screen uses, not merely on `spineCut` being null.
   * A spine whose track is missing, unmeasured or silent yields no spine cut either, and calling
   * that media-only would tell one screen the clips are the film while Exports still treats the
   * song as authoritative — and a track that later measured would yank the canvas out from under
   * somebody mid-edit. A production with a spine is never this, however unresolved that spine is.
   */
  const mediaOnly =
    cut !== null && view.kind === "scene-order" && (production?.scenes ?? []).every((scene) => orderedShots(scene).length === 0);
  // The production's own view of the world's files (SPEC-020 R-13): another production's scoped media stays out of this Library and picker.
  const artifacts = artifactsForProduction(world?.artifacts ?? [], prodId);
  // A placed file is named the way the Artifacts page names it (issue 1005): by what it is
  // linked to, and by its file only when nothing names it.
  const linkName = useMemo(() => linkNameResolver(world), [world]);
  const nameOf = (artifact: ArtifactSidecar): string => artifactDisplayName(artifact, linkName);
  /*
   * One render plan for the preview and the export (SPEC-038 R-1, issue 680), derived by the
   * editor's own hook from these inputs and nothing else: the transport's clock is not among
   * them, so playback reuses the plan and only an authored change rebuilds it (issue 1158).
   */
  const subtitleHidden = subtitleTracks.some((track) => track.id === subtitleView && track.muted);
  const { renderPlan } = useRenderPlan({
    production,
    artifacts: world?.artifacts,
    timelineState,
    timeline: pictureReview.timeline ?? transitionReview.timeline ?? editableTimeline,
    timelineError,
    subtitleView,
    subtitleHidden,
  });
  const effectProjection = useEffectReviewProjection({ worldId, production, artifacts: worldArtifacts,
    current: pictureReview.timeline ?? transitionReview.timeline ?? editableTimeline, canonical: renderPlan?.ok ? renderPlan.plan : null, frameRate, active: effectReview.active,
    staleReason: effectReview.freshness.checking ? "Checking reviewed sources…" : effectReview.freshness.staleReason });
  const effectTimeline = effectProjection.timeline, effectPreviewPlan = effectProjection.plan, effectAnalysisContext = effectProjection.context;
  // SPEC-069 R-17. Only the monitor changes. Proposals, checks, scan and export
  // continue to see missing footage, even while its storyboard picture plays.
  const shape = production && productionShape(production.meta);
  const animaticKey = worldId && prodId && (shape?.kind === "film" || shape?.isEpisodic) &&
    !production?.spine && !mediaOnly && timelineState.status === "ready" && !timelineError && renderPlan !== null &&
    !effectReview.active && !transitionReview.active && !pictureReview.active ? worldId + "/" + prodId : null;
  // A gap under a line can block playback. Keep its repair controls reachable.
  const inspectingAnimatic = animaticKey !== null && animaticFor === animaticKey;
  const animatic = inspectingAnimatic && renderPlan?.ok === true;
  const { renderPlan: boardPlan } = useRenderPlan({ production: animatic ? production : null,
    artifacts: world?.artifacts, timelineState, timeline: editableTimeline, timelineError, subtitleView, subtitleHidden, animatic });
  const effectDraft = useHumanEffectDraft(effectTimeline, selected?.kind === "effect" ? selected.id : null,
    boardPlan?.ok ? boardPlan.plan : effectPreviewPlan, setTimelineCommandError);
  // A live trim can extend into a saved gap or beyond the saved end. Preview that draft through
  // the same planner; the authoritative plan still owns exports and proposal review.
  const { renderPlan: draftRenderPlan } = useRenderPlan({ production: draft ? production : null,
    artifacts: world?.artifacts, timelineState, timeline: draft, timelineError, subtitleView, subtitleHidden, animatic });
  const previewResult = draftRenderPlan?.ok ? draftRenderPlan : boardPlan;
  const previewPlan = previewResult?.ok ? previewResult.plan : effectProjection.canonicalPlan;
  /*
   * A plan the projection refuses — a placed artifact the world no longer has, say — blocks the
   * preview and the export by name, and nothing else (SPEC-039 R-39, R-40): the editor stays
   * editable so the clip can be removed, and Undo still works. Only an invalid or unresolvable
   * timeline record blocks editing.
   */
  const renderError = renderPlan !== null && !renderPlan.ok ? renderPlan.reason : view.kind === "unavailable" && timelineState.status !== "ready" ? view.reason : null;
  const planTotalSec = effectProjection.canonicalPlan?.totalSec ?? null;
  /*
   * Two lengths. The CANVAS is how much timeline to draw and must extend past the last clip or
   * there is nowhere to drop the next one; the FILM is how long the thing actually is. Trailing
   * editing headroom is not part of the film, so it is the film that plays and the film the
   * header states — presenting the canvas as the runtime would let "Watch from top" run on into
   * blank editor space the export never emits. Both come from the plan, which reads the record
   * the editor edits; a production with no story keeps room past its last clip for the next one.
   */
  const mediaCanvasSec = spineCut
    ? spineCut.trackDurationSec
    : Math.max(cut?.totalSec ?? 0, planTotalSec ?? 0, mediaOnly ? (planTotalSec ?? 0) + MEDIA_CANVAS_HEADROOM_SEC : 0);
  const canvasSec = Math.max(mediaCanvasSec, ...(effectTimeline?.tracks.flatMap(track => (track.effects ?? []).map(effect => (effect.startFrame + effect.durationFrames) / frameRate)) ?? []));
  // The live film can grow under a trim; its canvas scale must keep the pointerdown geometry.
  const filmSec = previewPlan?.totalSec ?? mediaCanvasSec;
  /** Lane layout and scrubbing get the canvas; playback and the readout get the film. */
  const totalSec = canvasSec;
  /** Where play stops: a scene open in the Cut plays to its own last frame (design turn 293c). */
  const sceneStop = useRef<ReturnType<typeof useSceneRange>>(null);
  /** What the last rippled edit in a scene moved (293d): the scenes after it and by how much, said once it lands. */
  const [rippleNote, setRippleNote] = useState<{ revision: number | null; deltaFrames: number; scenes: number[] } | null>(null);
  const transport = useCutTransport(filmSec, sceneStop);
  const startCut = production && productionShape(production.meta).kind === "film" && !production.spine &&
    searchParams.size === 0 && !exportOpen && storyShotCount(production) > 0 && timelineError === null && editableTimeline !== null &&
    editableTimeline.revision === 0 && editableTimeline.tracks.length === 1 &&
    editableTimeline.tracks.every(track => !track.clips.length && !track.cues?.length && !track.effects?.length) &&
    !editableTimeline.library.length &&
    production.editorRequests.every(request => request.status !== "pending") &&
    !effectReview.active && !transitionReview.active && !pictureReview.active;
  const canvasVisible = !startCut;
  /** How much wider a scene open in the Cut draws the lanes (useSceneWindow, below): a two-finger scrub reads it. */
  const laneFactor = useRef(1);
  const touchLanes = useTouchLanes({ canvasVisible, phone, transport, totalSec, zoom, setZoom, laneFactor });
  useEffectReviewPosition(effectReview, { ownerKey: `${worldId}/${prodId}`, frameRate, transport, canvas: touchLanes.canvas, canvasVisible, selected, onSelect: setSelected });
  // Where the cuts are, so a dragged clip lands on a boundary rather than near one — the snap the
  // LTX port has always offered and nothing had yet asked for.
  /*
   * What the preview shows: the plan's answer at every edge, on either clock. The song clock keeps
   * its own spans until its timeline is materialised (SPEC-037 §2.3).
   */
  /** Keyed on the plan, so the preview's frame loop restarts when the film changes and not before. */
  const spans = useMemo(
    () => (draftRenderPlan?.ok ? planSpans(draftRenderPlan.plan) : boardPlan?.ok ? planSpans(boardPlan.plan) : effectReview.active && effectProjection.canonicalPlan ? planSpans(effectProjection.canonicalPlan)
      : spineCut ? spineSpans(spineCut) : renderPlan?.ok ? planSpans(renderPlan.plan) : []),
    [draftRenderPlan, boardPlan, !!effectReview.active, effectProjection.canonicalPlan, spineCut, renderPlan],
  );
  /*
   * What a song not yet opened on the timeline still holds in `cut.json`: counted, because the
   * opening folds it in, and a split is not counted twice — the sound half files a second record
   * over the same file, which a person dropped once and will see as one clip.
   */
  const legacyClipCount = (production?.cut.overlays ?? []).filter((o) => (o.audio ?? "keep") !== "only").length;
  /** The fence for the first materialising command; null while the song is unmeasured. */
  const sourceFingerprint = production ? timelineSourceFingerprint(production, masterDurationSec) : null;
  /*
   * A saved record is fenced by its revision alone; the fingerprint fences only the first
   * assembly (SPEC-037 R-24). A song whose master lost its measurement must still be editable
   * once it is on the timeline, so the fence falls back to the story's for a ready record —
   * the coordinator does not read it there (round six).
   */
  const fence = sourceFingerprint ?? (production && timelineState.status === "ready" ? storyTimelineFingerprint(production) : null);
  /** What the record holds, legacy placements folded in — or, for a song not yet opened, what the opening will fold (round ten). */
  const clipCount = editableTimeline
    ? editableTimeline.tracks.reduce((count, track) => count + track.clips.length, 0)
    : legacyClipCount;
  const libraryItems: readonly TimelineLibraryItem[] = editableTimeline?.library ?? [];
  /*
   * A ghost (SPEC-039 R-33): a pending request's commands applied to the live base in memory
   * and drawn in its place while the card is previewed. Never saved, and gone the moment the
   * request is decided or the base moves under it.
   */
  const ghostRequest =
    ghostRequestId === null
      ? null
      : (production?.editorRequests.find((request) => request.id === ghostRequestId && request.status === "pending") ?? null);
  let ghostTimeline: ProductionTimeline | null = null;
  if (ghostRequest !== null && editableTimeline !== null && editorRequestStaleness(ghostRequest, timelineState, sourceFingerprint) === null) {
    const ghost = previewEditorRequest(editableTimeline, ghostRequest.commands);
    ghostTimeline = ghost.ok ? ghost.timeline : null;
  }
  const decideRequest = (requestId: string, decision: "accept" | "reject") => {
    if (!worldId || !prodId) return;
    setGhostRequestId(null);
    setTimelineCommandError(null);
    if (decision === "accept") setInFlight({ revision: timelineRevision, since: Date.now() });
    decideEditorRequest(worldId, prodId, requestId, decision);
  };
  const shownTimeline = effectDraft.draft ?? (pictureReview.timeline ?? transitionReview.timeline ?? (effectReview.active ? effectTimeline : draft ?? ghostTimeline ?? editableTimeline));
  /*
   * The strip under a clip reads its in-point from the resolver's entry, and a live head trim
   * shows the draft: resolved from the saved record, the entry would name the old in-point until
   * the command round-trips, and the strip would go on showing frames before the new head. So a
   * draft or a ghost is resolved too, at the record's own cost; the saved cut stands in if the
   * resolver refuses it.
   */
  let shownCut = cut;
  if (production && shownTimeline && shownTimeline !== editableTimeline && cut !== null && !(production.spine && timelineState.status !== "ready")) {
    try {
      shownCut = resolvePictureTimeline(production, { status: "ready", timeline: shownTimeline }, world?.artifacts ?? []);
    } catch {
      shownCut = cut;
    }
  }
  // Use only the monitor's own slots. A proposed edit can show another clip under the same ID.
  const rehearsalPictures = animatic && previewResult?.ok && shownTimeline === (draftRenderPlan?.ok ? draft : editableTimeline)
    ? previewResult.basePictures : undefined;
  const views = shownTimeline ? pictureClipViews(shownTimeline, shownCut, artifacts, nameOf, rehearsalPictures) : [];
  /*
   * The Cut by scene (design turn 293). The scenes in story order, each its stretch of the record
   * the Cut edits; a scene opened by its address is that stretch of the one film timeline. Read
   * from the saved record, not a draft, so a scene does not change size under a trim in hand.
   * The song clock and a film of placed files have no scenes to cut by; a phone keeps the film.
   */
  const byScene = !!production && production.spine === null && production.scenes.length > 0 && !mediaOnly;
  const posterKey = views.map((view) => `${view.clip.id}:${view.poster ?? ""}`).join("|");
  const scenes = useMemo(() => (byScene && production ? cutScenes(production, editableTimeline, views, frameRate) : []),
    // The views are new every render; their pictures are what is read of them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [byScene, production, editableTimeline, frameRate, posterKey]);
  /*
   * A series: its episodes, each the stretch of its scenes (design turn 295). An episode opened by
   * its address is that stretch of the one timeline, as a scene is; a scene and an episode are not
   * open at once.
   */
  const episodes = useMemo(() => (byScene && production && production.episodes.length > 0 ? cutEpisodes(production, editableTimeline, scenes) : []),
    [byScene, production, editableTimeline, scenes]);
  const sceneParam = phone ? null : searchParams.get("scene");
  const episodeParam = phone ? null : searchParams.get("episode");
  const openScene = scenes.find((scene) => scene.sceneId === sceneParam) ?? null;
  const openEpisode = openScene !== null ? null : episodes.find((episode) => episode.episodeId === episodeParam) ?? null;
  const openStretch = openScene?.stretch ?? null;
  // A recording can be missing elsewhere in the film. Ask the export
  // planner about the saved scene, including any sound that crosses its edges.
  const sceneOnlyExport = useMemo(() => {
    if (!renderError || !animaticKey || !openStretch || !production || timelineState.status !== "ready") return false;
    const { startFrame, endFrame } = openStretch;
    return buildRenderPlan({ production, artifacts: worldArtifacts ?? [], timeline: timelineState,
      scope: { kind: "range", startFrame, endFrame }, preset: defaultExportPreset(production.meta) }).ok;
  }, [renderError, animaticKey, openStretch, production, worldArtifacts, timelineState]);
  /** The stretch of the film the Cut is open on: a scene's or an episode's; null for the whole film. */
  const openWindow = openScene !== null ? openStretch : openEpisode?.stretch ?? null;
  const sceneRange = useSceneRange(openScene ?? openEpisode, frameRate);
  sceneStop.current = sceneRange;
  const openSceneById = (sceneId: string) => setSearchParams((params) => { params.set("scene", sceneId); params.delete("episode"); return params; });
  const openEpisodeById = (episodeId: string) => setSearchParams((params) => { params.set("episode", episodeId); params.delete("scene"); return params; });
  const openWholeFilm = () => setSearchParams((params) => { params.delete("scene"); params.delete("episode"); return params; });
  useEffect(() => { setRippleNote(null); }, [sceneParam, episodeParam, worldId, prodId]);
  useEffect(() => { if (timelineCommandError !== null) setRippleNote(null); }, [timelineCommandError]);
  // A scene opened with the playhead elsewhere brings it to the scene's top.
  const openStart = openWindow?.startFrame ?? null, openEnd = openWindow?.endFrame ?? null;
  useEffect(() => {
    if (openStart === null || openEnd === null) return;
    const at = transport.timeRef.current * frameRate;
    if (at < openStart || at >= openEnd) transport.seek(openStart / frameRate);
    // Only as a scene opens: a playhead moved within it afterwards is the person's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openScene?.sceneId, openEpisode?.episodeId, openStart === null]);
  /** Whenever the film has more than one scene and any is on the timeline, its scenes are a strip of bands over the picture (293a). */
  const showStrip = byScene && scenes.length > 1 && scenes.some((scene) => scene.stretch !== null);
  const notLaidOut = openScene !== null && openScene.stretch === null;
  const sceneGaps = openStretch === null ? 0 : views.filter((view) => view.gap && openStretch.clipIds.includes(view.clip.id)).length;
  const usedShotIds = new Set(
    editableTimeline
      ? editableTimeline.tracks.flatMap((track) => track.clips.flatMap((clip) => (clip.source.kind === "shot" ? [clip.source.shotId] : [])))
      : cut?.entries.map((entry) => entry.shot.id) ?? [],
  );
  const pictureTrack = editableTimeline ? basePictureTrack(editableTimeline) : null;
  const requestedPlacement = searchParams.get("placeTake");
  const placementScene = requestedPlacement ? production?.scenes.find(scene => scene.id === searchParams.get("scene")) : null;
  const placementShot = placementScene && orderedShots(placementScene).find(shot => shot.id === searchParams.get("shot"));
  const placementTake = placementShot && production?.selections[placementShot.id]?.acceptedTakeId === requestedPlacement
    ? production.takes.find(take => take.id === requestedPlacement && take.kind === "clip" && take.coversShots.includes(placementShot.id))
    : null;
  const closePlacement = () => setSearchParams({ editor: "full" }, { replace: true });
  const orderedPictureClips = pictureTrack ? orderedTrackClips(pictureTrack) : [];
  const allClips = editableTimeline
    ? editableTimeline.tracks.flatMap((track) => track.clips.map((clip) => ({ clip, track })))
    : [];
  const drift = production && editableTimeline && timelineState.status === "ready" ? storyOrderDrift(production, editableTimeline) : null;
  const allCues = editableTimeline ? editableTimeline.tracks.flatMap((track) => (track.cues ?? []).map((cue) => ({ cue, track }))) : [];
  const allEffects = effectTimeline?.tracks.flatMap(track => track.effects ?? []) ?? [];
  const selectedExists =
    selected?.kind === "picture"
      ? spineCut
        ? spineCut.segments.some((segment) => segment.kind === "clip" && segment.shotId === selected.id)
        : allClips.some(({ clip }) => clip.id === selected.id)
      : selected?.kind === "cue"
        ? allCues.some(({ cue }) => cue.id === selected.id)
        : selected?.kind === "effect" && allEffects.some(effect => effect.id === selected.id);
  // Several titles keep those still on the timeline; one left is a title selected alone.
  const textIdsKept = selected?.kind === "texts"
    ? selected.ids.filter(id => allClips.some(({ clip }) => clip.id === id && clip.source.kind === "text")).join(" ") : "";
  const keptTexts = useMemo((): CutSelection | null => {
    const ids = textIdsKept === "" ? [] : textIdsKept.split(" ");
    return ids.length > 1 ? { kind: "texts", ids } : ids.length === 1 ? { kind: "picture", id: ids[0]! } : null;
  }, [textIdsKept]);
  // Nothing is selected until someone selects (R-25a): the Inspector opens on the cut, and
  // Escape has something to clear only after a click. A selection that no longer exists reads as none.
  const activeSelection: CutSelection | null = selected?.kind === "texts"
    ? (keptTexts?.kind === "texts" && keptTexts.ids.length === selected.ids.length ? selected : keptTexts)
    : selectedExists ? selected : null;
  const selectedTextIds = useMemo(() => new Set(activeSelection?.kind === "texts" ? activeSelection.ids : []), [activeSelection]);
  const revealDetails = () => {
    setDetailTab("inspector");
    setLibraryOpen(false);
    if (phone) return;
    setRightOpen(true);
    if (
      editorMediaMatches("(max-width: 899px)") ||
      (libraryOpen && editorMediaMatches(LIBRARY_DRAWER_QUERY))
    ) {
      queueMicrotask(() => focusFirstControl(rightPanelRef.current));
    }
  };
  const isTitle = (id: string) => allClips.some(({ clip }) => clip.id === id && clip.source.kind === "text");
  /**
   * Select a clip. With Shift, Ctrl or Cmd held over a title, while titles are selected, the title
   * joins the selection or leaves it (SPEC-065 R-31) — at the desk only: a phone selects one clip
   * at a time (turn 277 rule 14), and a press with a modifier on anything else selects that alone.
   * There is no range: across tracks there is no order a range would follow.
   */
  const selectPicture = (id: string, extend = false) => {
    setSelectedTransition(null);
    const current = activeSelection?.kind === "texts" ? activeSelection.ids
      : activeSelection?.kind === "picture" && isTitle(activeSelection.id) ? [activeSelection.id] : null;
    if (extend && !phone && current !== null && isTitle(id)) {
      // A text-set names at most fifty clips (R-25), so a fifty-first title is not added.
      const next = current.includes(id) ? current.filter(other => other !== id) : current.length >= TEXT_SET_MAX_CLIPS ? current : [...current, id];
      setSelected(next.length > 1 ? { kind: "texts", ids: next } : next.length === 1 ? { kind: "picture", id: next[0]! } : null);
      revealDetails();
      return;
    }
    setSelected({ kind: "picture", id });
    revealDetails();
  };
  const selectCue = (id: string) => {
    setSelectedTransition(null);
    setSelected({ kind: "cue", id });
    revealDetails();
    if (phone) setRightOpen(true);
  };
  useEffect(() => {
    const inspect = (event: Event) => { const detail = (event as CustomEvent<{ key: string; pair: TransitionPair }>).detail;
      if (detail.key !== `${worldId}/${prodId}`) return; setSelectedTransition(detail.pair); setSelected(null); setDetailTab("inspector"); setRightOpen(true); };
    window.addEventListener("arke-inspect-transition", inspect); return () => window.removeEventListener("arke-inspect-transition", inspect);
  }, [worldId, prodId]);
  const selectEffect = (id: string) => { setSelectedTransition(null); setSelected({ kind: "effect", id }); revealDetails(); if (phone) setRightOpen(true); };
  useEffect(() => {
    const inspect = (event: Event) => { const detail = (event as CustomEvent<{ key: string; clipId: string }>).detail;
      if (detail.key !== `${worldId}/${prodId}`) return; setSelectedTransition(null); setSelected({ kind: "picture", id: detail.clipId }); setDetailTab("inspector"); setRightOpen(true); };
    window.addEventListener("arke-inspect-picture", inspect); return () => window.removeEventListener("arke-inspect-picture", inspect);
  }, [worldId, prodId]);
  useEffect(() => {
    const inspection = effectReview.state.inspect;
    if (!inspection || inspection.ref.versionId !== effectReview.active?.ref.versionId) return;
    setArkeOpen(false);
    // Below 1100px the chat lies over the Cut, so the Inspector this opens would sit under it
    // (SPEC-053 R-31); Back to proposal opens the chat again.
    if (compact) globalChat?.close();
    selectEffect(inspection.effectId);
  }, [effectReview.state.inspect?.serial]);
  useEffect(() => {
    if (!effectReview.state.cardFocus) return;
    // Review navigation replaces the phone sheet; an already-open Arke sheet otherwise stays
    // covered by the newer Inspector in the overlay stack (SPEC-053 R-31, R-39).
    if (phone) setRightOpen(false);
    setLibraryOpen(false);
    showArke(arkePanel);
  }, [effectReview.state.cardFocus?.serial]);
  const selectedCueId = activeSelection?.kind === "cue" ? activeSelection.id : null;
  // What the cut uses is what the record holds (round four): a legacy placement is a typed clip
  // on it from the moment the production opens.
  const usedArtifactIds = new Set(
    editableTimeline?.tracks.flatMap((track) => track.clips.flatMap((clip) => (clip.source.kind === "artifact" ? [clip.source.artifactId] : []))) ?? [],
  );
  // The film's length, which the plan states: a song on a timeline with no picture yet is as long
  // as the song, where the picture track alone read 0s (issue 3086).
  const cutMeta = spineCut
    ? `${runtimeSeconds(spineCut.trackDurationSec)} · ${runtimeSeconds(spineCut.trackDurationSec - spineCut.blackSec)} of ${runtimeSeconds(spineCut.trackDurationSec)} covered · cut to the track`
    : mediaOnly
      ? `${runtimeSeconds(filmSec)} · no story · what you place is the film`
      : cut
        ? `${runtimeSeconds(planTotalSec ?? cut.totalSec)} · ${cut.covered} of ${storyShotCount(production)} shots covered · ${production?.spine ? "cut to the track" : timelineState.status === "ready" ? "saved timeline" : "nothing saved yet"}`
        : "";
  const selectedPictureClip =
    activeSelection?.kind === "picture"
      ? (orderedPictureClips.find((clip) => clip.id === activeSelection.id) ?? null)
      : null;
  const selectedAny = activeSelection?.kind === "picture" ? (allClips.find(({ clip }) => clip.id === activeSelection.id) ?? null) : null;
  // The selection as the lanes draw it right now — the draft under a grip — so the Inspector's
  // timing rows move with the hand rather than freezing until release (issue 1036).
  const shownClips = shownTimeline ? shownTimeline.tracks.flatMap((track) => track.clips.map((clip) => ({ clip, track }))) : allClips;
  const shownSelected = activeSelection?.kind === "picture" ? (shownClips.find(({ clip }) => clip.id === activeSelection.id) ?? selectedAny) : null;
  const selectedEffect = activeSelection?.kind === "effect" ? allEffects.find(effect => effect.id === activeSelection.id) ?? null : null;
  const shownEffect = selectedEffect ? shownTimeline?.tracks.flatMap(track => track.effects ?? []).find(effect => effect.id === selectedEffect.id) ?? selectedEffect : null;
  const selectedTimed = selectedEffect ?? selectedAny?.clip ?? null;
  // The titles selected, as the lanes draw them, for the Inspector's look on several (rule 14).
  const shownTexts = activeSelection?.kind === "texts" ? shownClips.filter(({ clip }) => selectedTextIds.has(clip.id)) : [];
  const textSelected = activeSelection?.kind === "texts" || selectedAny?.clip.source.kind === "text";
  const readLabels = useMemo(() => dialogueLabels(editableTimeline, production, world?.sheets), [editableTimeline, production, world?.sheets]);
  const selectedRead = selectedAny && readLabels.get(selectedAny.clip.id);
  const selectedLabel = selectedEffect ? effectPresetDefinition(selectedEffect.preset).label : selectedRead ?? selectedAny?.clip.source.label ?? "";
  const selectedPictureIndex = selectedPictureClip
    ? orderedPictureClips.findIndex((clip) => clip.id === selectedPictureClip.id)
    : -1;
  const timelineRevision = timelineState.status === "ready" ? timelineState.timeline.revision : null;
  const timelineUndo = timelineState.status === "ready" ? timelineState.timeline.history.undo.length : 0;
  const timelineRedo = timelineState.status === "ready" ? timelineState.timeline.history.redo.length : 0;
  const commandPending = inFlight !== null && inFlight.revision === timelineRevision;
  useEffect(() => {
    if (inFlight === null) return;
    if (inFlight.revision !== timelineRevision) {
      setInFlight(null);
      return;
    }
    // A command answers in well under eight seconds or something is wrong. Speech drafting
    // transcribes every Dialogue clip in turn and is not wrong at a minute; releasing its gate
    // early let a second edit land under it and discard the whole draft (round eight).
    const timer = window.setTimeout(() => setInFlight((pending) => (pending === inFlight ? null : pending)), inFlight.patient ? 600_000 : 8000);
    return () => window.clearTimeout(timer);
  }, [inFlight, timelineRevision]);
  const currentCommandsDisabled =
    effectReview.active !== null ||
    timelineError !== null ||
    !worldId ||
    !prodId ||
    !production ||
    editableTimeline === null ||
    commandPending ||
    importing ||
    fence === null ||
    // A ghost is the request's timeline, not the live one; a gesture drawn against it would
    // land against the record and mean something else (round eight). Decide the card first.
    ghostTimeline !== null;
  const commandsDisabled = currentCommandsDisabled || transitionReview.active !== null || pictureReview.active !== null;
  const effectCommandsDisabled = effectReview.active
    ? effectReview.active.comparison !== "suggested" || effectReview.active.family.status !== "pending" || effectReview.busy ||
      effectReview.freshness.checking || !!effectReview.freshness.staleReason || connection !== "open" || !effectTimeline || timelineError !== null
    : commandsDisabled;
  const selectionCommandsDisabled = selectedEffect ? effectCommandsDisabled : commandsDisabled;
  const sourceLength = useMemo(
    () => (production ? sourceLengthFramesFor(production, artifacts) : () => undefined),
    [production, artifacts],
  );
  const sendPictureMove = (direction: "earlier" | "later") => {
    if (effectReview.active || transitionReview.active || pictureReview.active) return;
    if (!worldId || !prodId || !production || !selectedPictureClip || commandPending || fence === null || ghostTimeline !== null) return;
    setTimelineCommandError(null);
    setInFlight({ revision: timelineRevision, since: Date.now() });
    moveTimelinePictureClip(worldId, prodId, selectedPictureClip.id, direction, timelineRevision, fence);
  };
  /** Every editor action reaches the coordinator through here: one batch, one revision, one Undo step. */
  const sendCommands = (commands: TimelineCommand[], label?: string) => {
    if (pictureReview.active) {
      if (pictureReview.active.comparison !== "suggested" || pictureReview.pending || pictureReview.checking || pictureReview.stale || !commands.every(isPictureAppearanceCommand)) { setTimelineCommandError("Edit picture appearance in Suggested, or close review to change Current."); return; }
      pictureReview.operate({ kind: "edit", ref: pictureReview.active.ref, commands }); return;
    }
    if (transitionReview.active) {
      if (transitionReview.active.comparison !== "suggested" || !commands.every(isTransitionCommand)) { setTimelineCommandError("Edit crossfades in Suggested, or close review to change Current."); return; }
      transitionReview.operate({ kind: "edit", ref: transitionReview.active.ref, commands });
      return;
    }
    if (effectReview.active) {
      if (effectCommandsDisabled || !effectTimeline) return;
      const next = effectReviewCommandIntent(effectTimeline, commands);
      if (!next.ok) { setTimelineCommandError(next.reason); return; }
      effectDraft.preview(null);
      effectReview.intent(effectReview.active.ref, next.intent);
      return;
    }
    if (commandsDisabled || !worldId || !prodId || !production || fence === null) return;
    setTimelineCommandError(null);
    effectDraft.preview(null);
    // Inside a scene or an episode a trim or a ripple delete is the film's edit, and the scenes after it move with it (293d, 295).
    const batch = openWindow !== null && editableTimeline !== null ? rippledEdit(editableTimeline, commands as TimelineClipCommand[]) as TimelineCommand[] : commands;
    const ripple = batch.find((command): command is Extract<TimelineCommand, { kind: "ripple" }> => command.kind === "ripple");
    setRippleNote(ripple === undefined || openWindow === null ? null : {
      revision: timelineRevision,
      deltaFrames: ripple.deltaFrames,
      scenes: scenes.filter((scene) => scene.stretch !== null && scene.sceneId !== openScene?.sceneId && scene.stretch.startFrame >= ripple.atFrame).map((scene) => scene.number),
    });
    setInFlight({ revision: timelineRevision, since: Date.now() });
    sendTimelineCommands(worldId, prodId, batch, timelineRevision, fence, label);
  };
  const importMedia = (destination: MediaDestination, files?: File[]) => {
    if (remote || commandsDisabled || !worldId || !prodId || !fence) return;
    setTimelineCommandError(null);
    const result = importEditorMedia(worldId, { productionId: prodId, baseRevision: timelineRevision, sourceFingerprint: fence, destination }, files);
    importRequest.current = result.requestId; setImporting(result.requestId !== null);
    if (result.reason) setTimelineCommandError(result.reason);
    if (result.requestId !== null && files !== undefined && files.length > 0) {
      const requestId = result.requestId;
      setPendingImports((current) => [...current, { requestId, files: files.map((file) => ({ name: file.name, sizeBytes: file.size })), failures: null, destination }]);
    }
  };
  /** Copy a file from another world into this one and list it (issue 1033); answered like an upload. */
  const borrow = (slug: string, file: string) => {
    if (commandsDisabled || !worldId || !prodId || !fence) return;
    setTimelineCommandError(null);
    const result = borrowArtifacts(worldId, slug, [file], { productionId: prodId, baseRevision: timelineRevision, sourceFingerprint: fence, destination: "library" });
    importRequest.current = result.requestId; setImporting(result.requestId !== null);
    if (result.reason) setTimelineCommandError(result.reason);
    if (result.requestId !== null) {
      const requestId = result.requestId;
      setPendingImports((current) => [...current, { requestId, files: [{ name: file, sizeBytes: 0 }], failures: null, destination: "library" }]);
    }
  };
  /** Copy another production's accepted take into this Library (issue 2953); answered like an upload. */
  const borrowTake = (productionId: string, takeId: string, name: string) => {
    if (commandsDisabled || !worldId || !prodId || !fence) return;
    setTimelineCommandError(null);
    const result = borrowTakes(worldId, productionId, [takeId], { productionId: prodId, baseRevision: timelineRevision, sourceFingerprint: fence, destination: "library" });
    importRequest.current = result.requestId; setImporting(result.requestId !== null);
    if (result.reason) setTimelineCommandError(result.reason);
    if (result.requestId !== null) {
      const requestId = result.requestId;
      setPendingImports((current) => [...current, { requestId, files: [{ name, sizeBytes: 0 }], failures: null, destination: "library" }]);
    }
  };
  /** The frame a point on a lane strip names, the same arithmetic the lanes use. */
  const stripFrame = (laneWidth: number, x: number): number => Math.max(0, Math.round((x / Math.max(laneWidth, 1)) * Math.max(totalFrames, 1)));
  const appendArtifact = (artifact: ArtifactSidecar) => {
    if (!editableTimeline) return;
    try { sendCommands(mediaPlacementCommands(editableTimeline, [artifact], "append", mintClipId), "Append media"); }
    catch (error) { setTimelineCommandError(error instanceof Error ? error.message : String(error)); }
  };
  const changeLibrary = (added: TimelineLibraryItem[], removed: TimelineLibraryItem[]) => {
    // One command holds at most 200 items (the schema's cap); a bigger choice is several in one batch.
    const chunks = <Kind extends "add-to-library" | "remove-from-library">(kind: Kind, items: TimelineLibraryItem[]) =>
      Array.from({ length: Math.ceil(items.length / 200) }, (_, index) => ({ kind, items: items.slice(index * 200, index * 200 + 200) }));
    sendCommands([...chunks("add-to-library", added), ...chunks("remove-from-library", removed)], added.length > 0 ? "Add to the library" : "Remove from the library");
  };
  useEffect(() => {
    if (searchParams.get("export") === null) return;
    setSearchParams(
      (params) => {
        params.delete("export");
        return params;
      },
      { replace: true },
    );
  }, [searchParams, setSearchParams]);
  useEffect(() => {
    if (effectReview.active || assembleSceneId === null || !worldId || !prodId || !production) return;
    const spend = () => setSearchParams(
      (params) => {
        params.delete("assemble");
        return params;
      },
      { replace: true },
    );
    // A production cut to a song places its shots at the song's times, by hand, and the authority
    // refuses to assemble one. The workspace no longer asks for it (issue 3151); an address that
    // still does is spent unsent rather than answered with a refusal nobody asked for.
    if (production.spine !== null) { spend(); return; }
    if (fence === null || timelineState.status === "invalid") return;
    const key = `${worldId}:${prodId}:${assembleSceneId}`;
    if (assembled.current === key) return;
    assembled.current = key;
    setTimelineCommandError(null);
    setInFlight({ revision: timelineRevision, since: Date.now() });
    sendTimelineAssemble(worldId, prodId, assembleSceneId, timelineState.status === "ready" ? timelineState.timeline.revision : null, fence);
    spend();
  }, [assembleSceneId, worldId, prodId, production, fence, timelineState, timelineRevision, setSearchParams]);
  useEffect(() => {
    const id = pendingSelect.current;
    if (id === null) return;
    if (allClips.some(({ clip }) => clip.id === id)) {
      pendingSelect.current = null;
      selectPicture(id);
      if (pendingWords.current === id) {
        pendingWords.current = null;
        setFocusWords(current => ({ clipId: id, serial: (current?.serial ?? 0) + 1 }));
        // On a phone the words are typed in the sheet, which opens with them (277j).
        if (phone) setRightOpen(true);
      }
    } else if (allEffects.some(effect => effect.id === id)) {
      pendingSelect.current = null;
      selectEffect(id);
    } else if (!commandPending && !effectReview.busy) {
      // The write was refused or answered without the clip: the old selection stands.
      pendingSelect.current = null;
      pendingWords.current = null;
    }
  });
  /**
   * Lay out a scene (design turn 293e): Arke's assembly, which puts it between the scenes around
   * it in story order. `again` lays a scene that is on the timeline out afresh in its place.
   */
  const layOutScene = (sceneId: string, again = false, digest?: string) => {
    if (commandsDisabled || !worldId || !prodId || fence === null || timelineState.status === "invalid") return;
    if (inspectingAnimatic && again && !digest) { setReviewLayout({ sceneId, again }); return; }
    setReviewLayout(null);
    if (phone && digest) setRightOpen(false);
    setTimelineCommandError(null);
    setInFlight({ revision: timelineRevision, since: Date.now() });
    sendTimelineAssemble(worldId, prodId, sceneId, timelineRevision, fence, again, digest);
  };
  /** Materialise the song's anchors as the first assembly (SPEC-037 R-13): an empty batch, fenced by the spine. */
  const openOnTimeline = () => {
    if (effectReview.active) return;
    if (!worldId || !prodId || spineCut === null || sourceFingerprint === null || commandPending || timelineState.status !== "absent") return;
    setTimelineCommandError(null);
    setInFlight({ revision: timelineRevision, since: Date.now() });
    sendTimelineCommands(worldId, prodId, [], null, sourceFingerprint, "Open the song on the timeline");
  };
  /*
   * A song that became the master after the timeline was saved (issue 3086). The opening above
   * only seeds an unsaved record, and a saved one is never rewritten by a spine edit (SPEC-037
   * R-4), so a person who imported the song first and let Arke make it the master afterwards had
   * a timeline with no song on it and nothing that said so. R-4 lets the editor say it and offer
   * the update; the update is the Library's own placement, so it is one revision and one Undo.
   */
  const masterArtifactId = production?.spine?.trackArtifactId ?? null;
  const songMissing = timelineState.status === "ready" && editableTimeline !== null && view.kind === "spine" && masterArtifactId !== null &&
    !editableTimeline.tracks.some(track => track.clips.some(clip => clip.source.kind === "artifact" && clip.source.artifactId === masterArtifactId));
  const addSong = () => {
    if (!songMissing || !editableTimeline || view.kind !== "spine") return;
    const master = artifacts.find(candidate => candidate.id === masterArtifactId);
    if (!master) { setTimelineCommandError("The song is not in this production's files."); return; }
    try { sendCommands(songPlacementCommands(editableTimeline, master, secondsToFrames(view.cut.trackDurationSec, frameRate), mintClipId()), "Add the song"); }
    catch (error) { setTimelineCommandError(error instanceof Error ? error.message : String(error)); }
  };
  const sendHistory = (action: "undo" | "redo") => {
    setRippleNote(null);
    if (pictureReview.active) { pictureReview.operate({ kind: "history", ref: pictureReview.active.ref, direction: action }); return; }
    if (transitionReview.active) { transitionReview.operate({ kind: "history", ref: transitionReview.active.ref, direction: action }); return; }
    if (effectReview.active) { if (effectCommandsDisabled) return; effectDraft.preview(null); effectReview.history(action); return; }
    if (commandPending) return;
    setTimelineCommandError(null);
    if (worldId && prodId && timelineRevision !== null) {
      setInFlight({ revision: timelineRevision, since: Date.now(), history: action });
      moveTimelineHistory(worldId, prodId, action, timelineRevision);
    }
  };
  const mintClipId = (): TimelineClipId => `cl_${ulid()}`;
  const playheadFrame = secondsToFrames(Math.max(0, Math.min(transport.time, totalSec)), frameRate);
  /*
   * A title typed shows in the Viewer before anything is saved (SPEC-065 R-32). The draft is drawn
   * at the frame the Viewer plans at, the default delivery's, and goes to the Viewer alone: not to
   * the spans or the monitor mix, which are keyed on the plan and would restart the sound on every
   * keystroke (issue 1158), and not to the lanes or the Inspector's heading, which keep the stored
   * words until the field commits.
   */
  // Only a portrait production plans at another size, so that is all the frame is keyed on.
  const viewerPreset = production ? defaultExportPreset(production.meta) : null;
  const viewerFrame = useMemo(() => (viewerPreset === null ? null : { width: PRESETS[viewerPreset].width, height: PRESETS[viewerPreset].height }), [viewerPreset]);
  const storedTextKey = activeSelection?.kind === "texts" ? activeSelection.ids.join(" ") : activeSelection?.kind === "picture" ? activeSelection.id : "";
  textSelection.current = storedTextKey;
  const storedTexts = useMemo((): TimelineClip[] => {
    if (editableTimeline === null || storedTextKey === "") return [];
    const ids = new Set(storedTextKey.split(" "));
    return editableTimeline.tracks.flatMap(track => track.clips.filter(clip => ids.has(clip.id) && clip.source.kind === "text"));
  }, [editableTimeline, storedTextKey]);
  const textDraft = useTextDraft({ timeline: editableTimeline, frame: viewerFrame, selected: storedTexts });
  const { renderPlan: textDraftRenderPlan } = useRenderPlan({ production: textDraft.viewer ? production : null,
    artifacts: world?.artifacts, timelineState, timeline: textDraft.viewer?.timeline ?? null, timelineError, subtitleView, subtitleHidden, animatic });
  const viewer = cutViewerPlan(draftRenderPlan?.ok ? draftRenderPlan.plan : null,
    textDraftRenderPlan?.ok && textDraft.viewer ? { plan: textDraftRenderPlan.plan, pictureUrls: textDraft.viewer.pictureUrls } : null, effectDraft.plan);
  // A draft belongs to the titles it was typed for, and the typeface list to the sheet it was opened
  // in: another selection starts with neither.
  const wantDraft = textDraft.want;
  useEffect(() => { setTypefaceList(false); wantDraft(null); }, [storedTextKey, wantDraft]);
  // Add's focus is spent once its title is left: coming back to it later selects nothing in Words.
  useEffect(() => { setFocusWords(current => (current !== null && current.clipId !== storedTextKey ? null : current)); }, [storedTextKey]);
  // A refusal answers the revision and the titles it was sent against.
  useEffect(() => { textCommit.current = null; setTextCommitRefusal(null); }, [timelineRevision, storedTextKey]);
  /*
   * A title's sheet starts at the Viewer's lower edge on a phone, so the words stay in sight while
   * they change (277j); never below half the screen, or a tall film's Viewer would leave it no
   * room. A picture's sheet keeps the shell's place.
   */
  const [sheetTop, setSheetTop] = useState<number | null>(null);
  // Only upright: a phone on its side keeps the sheet beside the Viewer, from the top.
  const textSheet = portraitPhone && textSelected;
  useLayoutEffect(() => {
    const wrap = previewWrapRef.current;
    if (!textSheet || wrap === null) { setSheetTop(null); return; }
    const measure = () => setSheetTop(Math.round(Math.max(0, Math.min(wrap.getBoundingClientRect().bottom, window.innerHeight / 2))));
    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(wrap);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, [textSheet]);
  const backToEffectProposal = () => effectReview.backToProposal();
  const reviseEffectProposal = () => {
    const active = effectReview.active;
    if (!active) return;
    setEffectAsk({ line: "Revise this effects arrangement: ", text: "Revise this effects arrangement: ",
      subject: { kind: "effect-arrangement", scope: active.family.scope, reviewed: active.ref,
        ...(selectedEffect ? { selectedEffectId: selectedEffect.id as TimelineClipId } : {}) }, draft: true, press: ulid() });
    backToEffectProposal();
  };
  /** Every edge a drag can land against while Snap is on (issue 1034): clip edges on every lane, the playhead, zero. */
  const snapFrames = snap && shownTimeline ? (except: string) => snapCandidates(shownTimeline.tracks, playheadFrame, except) : null;
  /** The viewer follows an edge in hand (issue 1036): one seek per frame the edge crosses. */
  const scrubTo = (frame: number) => { transport.setPlaying(false); setScrubFrame(frame); };
  // Pointer updates set the draft and request a seek together. Apply the seek only after the
  // draft's duration is rendered, or an outward tail is clamped to the previous film end.
  useLayoutEffect(() => {
    if (scrubFrame === null) return;
    transport.seek(scrubFrame / frameRate);
    setScrubFrame(null);
  }, [scrubFrame, frameRate, transport.seek]);
  const effectAuthoring = shownEffect && shownTimeline ? {
    effect: shownEffect, timeline: shownTimeline, frameRate, playheadFrame,
    authoringRevision: effectReview.active?.authoringEpoch ?? editableTimeline?.revision, disabled: effectCommandsDisabled,
    onCommands: sendCommands, onPreview: effectDraft.preview, onScrub: scrubTo,
  } : undefined;
  /** A press on empty lane, measured across the track stack the same way the ruler measures itself. */
  const seekFromLane = seekDrag({ totalSec, transport, laneOf: (element) => element, seekOnPress: true });
  const canUndo = pictureReview.active ? !pictureReview.pending && !!pictureReview.active.family.undo.length : transitionReview.active ? !transitionReview.pending && !!transitionReview.active.family.undo.length : effectReview.active ? !effectCommandsDisabled && effectReview.canUndo : !commandsDisabled && timelineRevision !== null && timelineUndo > 0;
  const canRedo = pictureReview.active ? !pictureReview.pending && !!pictureReview.active.family.redo.length : transitionReview.active ? !transitionReview.pending && !!transitionReview.active.family.redo.length : effectReview.active ? !effectCommandsDisabled && effectReview.canRedo : !commandsDisabled && timelineRevision !== null && timelineRedo > 0;
  void inFlight?.since;
  // The monitor mix reads the same plan the export does (SPEC-038 R-13, R-17).
  const urlFor = useCallback((path: string) => (slug ? mediaUrl(slug, path) : null), [slug]);
  const [audition, monitor] = useState<RenderAudioItem | null>(null);
  // This copy reaches only the monitor. Export, history and the visible lanes keep the saved plan.
  const monitorPlan = useMemo(() => previewPlan && audition
    ? { ...previewPlan, audio: [...previewPlan.audio, audition] } : previewPlan, [previewPlan, audition]);
  usePlanAudio({ plan: monitorPlan, playing: transport.playing, timeRef: transport.timeRef, discontinuityRef: transport.discontinuityRef, urlFor });
  const cuePlan = previewPlan;
  const cueAt = useMemo(() => (cuePlan === null ? null : (sec: number) => cueAtSec(cuePlan, sec)), [cuePlan]);
  const playheadInsideSelected =
    selectedTimed !== null &&
    playheadFrame > selectedTimed.startFrame &&
    playheadFrame < selectedTimed.startFrame + selectedTimed.durationFrames;
  /*
   * What Split acts on: the selected clip when the playhead is inside it, otherwise the Picture
   * clip under the playhead, as the phone has always split. A press on the ruler to seek moves the
   * focus to the ruler, and Split asked for a clip selected with the playhead inside it as well, so
   * a person seeking and then splitting found it off (the editor review, 2026-12-17).
   */
  const pictureUnderPlayhead = playheadInsideSelected ? undefined : orderedPictureClips.find(clip => playheadFrame > clip.startFrame && playheadFrame < clip.startFrame + clip.durationFrames);
  const canSplit = playheadInsideSelected || pictureUnderPlayhead !== undefined;
  const splitAtPlayhead = () => {
    if (pictureUnderPlayhead) sendCommands([{ kind: "split", clipId: pictureUnderPlayhead.id, atFrame: playheadFrame, newClipId: mintClipId() }], "Split at the playhead");
    else selectedAction("split");
  };
  /** Placement from the Library (SPEC-039 R-9, R-10): one `place` command, never a host path. */
  const placeArtifact = (artifact: ArtifactSidecar, trackId: TimelineTrackId | null, frame: number,
    options: { kind?: "picture" | "audio"; newTrack?: boolean } = {}) => {
    if (!editableTimeline) return;
    const still = artifact.kind === "image" || artifact.kind === "board";
    const duration = still ? CLIP_DEFAULT_SEC : artifact.mediaInfo?.durationSec;
    if (!duration) { setTimelineCommandError("Measure this media before placing it."); return; }
    const durationFrames = Math.max(1, secondsToFrames(duration, frameRate));
    const kind = options.kind ?? (artifact.kind === "audio" ? "audio" : "picture");
    let track = trackId ? editableTimeline.tracks.find(candidate => candidate.id === trackId) : undefined;
    if (!track && !options.newTrack) track = editableTimeline.tracks.find(candidate => candidate.kind === kind && candidate.id !== basePictureTrack(editableTimeline)?.id &&
      !candidate.clips.some(clip => clip.startFrame < frame + durationFrames && clip.startFrame + clip.durationFrames > frame));
    const sound = track ? AUDIO_TRACK_KINDS.has(track.kind) : kind === "audio";
    if (sound ? !(artifact.kind === "audio" || artifact.kind === "video" && artifact.mediaInfo?.hasAudio) : !(still || artifact.kind === "video")) {
      setTimelineCommandError(sound ? "This media has no measured sound." : "This media has no picture."); return;
    }
    const commands: TimelineClipCommand[] = [];
    // The Library lists every file already (issue 1033); the record's set follows what is placed,
    // so Arke and the Artifacts page still see which files this cut has taken up.
    if (!editableTimeline.library.some((item) => item.kind === "artifact" && item.artifactId === artifact.id)) {
      commands.push({ kind: "add-to-library", items: [{ kind: "artifact", artifactId: artifact.id }] });
    }
    let target = track?.id;
    if (!target) {
      if (sound) { const added = newAudioTrack(editableTimeline); commands.push(added); target = added.trackId; }
      else {
        let number = 1; while (editableTimeline.tracks.some(candidate => candidate.id === 'tr_overlay-' + number)) number++;
        target = ('tr_overlay-' + number) as TimelineTrackId;
        commands.push({ kind: "add-track", trackId: target, trackKind: "picture", name: "Overlay " + number });
      }
    }
    const placedId = mintClipId();
    commands.push({ kind: "place", trackId: target, clip: { id: placedId, startFrame: frame, durationFrames, sourceInFrames: 0,
      source: { kind: "artifact", artifactId: artifact.id, label: artifact.file.split("/").pop() ?? artifact.file },
      ...(sound ? { gainDb: 0 } : artifact.kind === "video" ? { audio: "keep" as const } : {}),
    } });
    sendCommands(commands, "Place media"); pendingSelect.current = placedId;
  };
  /** The base track's click path (issue 1033): the file lands at the playhead, sliding past the clip under it as a shot does. */
  const placeAtPlayhead = (artifact: ArtifactSidecar) => {
    if (!editableTimeline) return;
    const base = basePictureTrack(editableTimeline);
    if (base === null) return;
    const still = artifact.kind === "image" || artifact.kind === "board";
    const seconds = still ? CLIP_DEFAULT_SEC : artifact.mediaInfo?.durationSec;
    if (!seconds) { setTimelineCommandError("Measure this media before placing it."); return; }
    const durationFrames = Math.max(1, secondsToFrames(seconds, frameRate));
    let startFrame = playheadFrame;
    for (const clip of orderedTrackClips(base)) {
      if (clip.startFrame < startFrame + durationFrames && clip.startFrame + clip.durationFrames > startFrame) startFrame = clip.startFrame + clip.durationFrames;
    }
    placeArtifact(artifact, base.id, startFrame);
  };
  /** A record entry for media the world lost or cannot use here comes off the Library by hand. */
  const removeFromLibrary = (item: TimelineLibraryItem) => sendCommands([{ kind: "remove-from-library", items: [item] }], "Remove from the library");
  const placeVoiceTake = (take: Take, shot: Shot, sceneNumber: number) => {
    if (!editableTimeline || !production) return;
    const measured = production.takeMediaInfo?.[take.id]?.mediaInfo.durationSec;
    const durationFrames = Math.max(1, secondsToFrames(measured ?? CLIP_DEFAULT_SEC, frameRate));
    const audioTracks = [...editableTimeline.tracks].sort((a, b) => a.order - b.order)
      .filter(track => AUDIO_TRACK_KINDS.has(track.kind) && !track.muted);
    const dialogue = audioTracks.find(track => track.kind === "audio" || track.kind === "dialogue") ??
      audioTracks.find(track => !track.clips.some(clip => clip.startFrame < playheadFrame + durationFrames && clip.startFrame + clip.durationFrames > playheadFrame)) ?? null;
    const commands: TimelineCommand[] = [];
    let fresh: TimelineTrackId = "tr_audio-1";
    if (dialogue === null) { const added = newAudioTrack(editableTimeline); fresh = added.trackId; commands.push(added); }
    let startFrame = playheadFrame;
    for (const other of orderedTrackClips(dialogue ?? { clips: [] })) {
      if (other.startFrame < startFrame + durationFrames && other.startFrame + other.durationFrames > startFrame) startFrame = other.startFrame + other.durationFrames;
    }
    const id = mintClipId();
    commands.push({
      kind: "place",
      trackId: dialogue?.id ?? fresh,
      clip: {
        id,
        startFrame,
        durationFrames,
        sourceInFrames: 0,
        source: {
          kind: "take",
          takeId: take.id,
          label: `SC ${sceneNumber} · SH ${shot.number} · ${(shot.audio?.line ?? "").slice(0, 40)}`,
          ...(shot.audio?.speaker !== undefined ? { sheetId: shot.audio.speaker } : {}),
        },
        gainDb: 0, role: "dialogue",
      },
    });
    sendCommands(commands, `Place line SH ${shot.number}`);
    pendingSelect.current = id;
  };
  const laneKindFor = (artifact: ArtifactSidecar): "picture" | "audio" => (artifact.kind === "audio" ? "audio" : "picture");
  const dropOnNewLane = (artifactId: string, laneWidth: number, x: number) => {
    const artifact = artifacts.find((candidate) => candidate.id === artifactId);
    if (!artifact) return;
    placeArtifact(artifact, null, Math.max(0, Math.round((x / Math.max(laneWidth, 1)) * Math.max(totalFrames, 1))), { kind: laneKindFor(artifact), newTrack: true });
  };
  /** The non-drag path for a shot the cut dropped (R-10): its clip lands on the base track at the playhead. */
  const placeShot = (shotId: string, frameWanted: number = playheadFrame, pinnedTake?: Take) => {
    if (!editableTimeline || !production) return;
    const found = production.scenes.flatMap((scene) => orderedShots(scene).map((shot) => ({ scene, shot }))).find(({ shot }) => shot.id === shotId);
    if (found === undefined) return;
    const durationFrames = Math.max(1, secondsToFrames(found.shot.durationSec ?? CLIP_DEFAULT_SEC, frameRate));
    // The playhead usually sits inside a clip; the shot slides to the first free span after it
    // rather than being refused for the overlap (round eleven).
    const base = basePictureTrack(editableTimeline);
    if (base === null) return;
    let startFrame = frameWanted;
    for (const clip of orderedTrackClips(base ?? { clips: [] })) {
      if (clip.startFrame < startFrame + durationFrames && clip.startFrame + clip.durationFrames > startFrame) startFrame = clip.startFrame + clip.durationFrames;
    }
    sendCommands(
      [
        {
          kind: "place",
          trackId: base.id,
          clip: {
            id: mintClipId(),
            startFrame,
            durationFrames,
            sourceInFrames: 0,
            source: pinnedTake
              ? { kind: "take", takeId: pinnedTake.id, offsetSec: production.selections[shotId]?.trimInSec ?? 0, label: found.shot.title }
              : { kind: "shot", shotId, sceneNumber: found.scene.number, shotNumber: found.shot.number, label: found.shot.title },
          },
        },
      ],
      `Place ${found.shot.title}`,
    );
  };
  /**
   * Add text (SPEC-065 R-29, R-30): one batch — a new Overlay track when no Picture track has the
   * four seconds free, and the title — so one revision and one Undo. The title arrives selected with
   * its words selected, ready to type over.
   */
  const addText = () => {
    if (!editableTimeline || commandsDisabled) return;
    const clipId = mintClipId();
    let commands: TimelineClipCommand[];
    try { commands = textAddCommands(editableTimeline, { playheadFrame, clipId }); }
    catch (error) { setTimelineCommandError(error instanceof Error ? error.message : String(error)); return; }
    sendCommands(commands, "Add text");
    pendingSelect.current = clipId;
    pendingWords.current = clipId;
  };
  /**
   * A text field's commit: one batch, its field remembered so a refusal of it is shown there. A
   * field left by pressing another clip commits from the render it was typed in, so this is that
   * render's selection, not the one the press made.
   */
  const sendText = (commands: TimelineCommand[], label: string, field: string) => {
    if (commandsDisabled) return;
    textCommit.current = { field, selection: storedTextKey };
    setTextCommitRefusal(null);
    sendCommands(commands, label);
  };
  const textContext: TextInspectorContext = {
    draft: textDraft, focusWords, commitRefusal: textCommitRefusal, onText: sendText,
    typefaceList: phone && typefaceList, onTypefaceList: setTypefaceList,
  };
  /**
   * Whether a frame of the film lies outside the scene open in the Cut. A scene not yet laid out holds
   * no frame: its lanes are ghosts, and a clip located from there has nothing to scroll to until the
   * whole film shows (codex on PR 3533).
   */
  const outsideOpenScene = (frame: number) => (openScene !== null || openEpisode !== null) && (openWindow === null || frame < openWindow.startFrame || frame >= openWindow.endFrame);
  /** Locate (R-11, R-16): select the use and bring the playhead to it. Nothing is written. */
  const locateClip = (clipId: TimelineClipId, startFrame: number) => {
    // A use outside the scene open is in the film: the whole film shows it.
    if (outsideOpenScene(startFrame)) openWholeFilm();
    selectPicture(clipId);
    transport.seek(startFrame / frameRate);
    // Zoomed in, the use can sit past the canvas edge; a locate that leaves it there is a no-op to the eye.
    queueMicrotask(() => document.querySelector<HTMLElement>(`[data-clip="${clipId}"]`)?.scrollIntoView?.({ block: "nearest", inline: "center" }));
  };
  // A sync review names a passage in scene time. Recheck it on arrival so
  // moving an earlier scene is safe and an old link cannot select a new edit.
  const syncRequest = searchParams.get("syncReview");
  const atFrame = searchParams.get("atFrame");
  const seekStretch = atFrame && scenes.find(scene => scene.sceneId === searchParams.get("scene"))?.stretch;
  useEffect(() => {
    if (!atFrame || !/^\d+$/.test(atFrame) || !seekStretch || Number(atFrame) < seekStretch.startFrame || Number(atFrame) >= seekStretch.endFrame) return;
    transport.seek(Number(atFrame) / frameRate);
    setSearchParams(params => { params.delete("atFrame"); return params; }, { replace: true });
  }, [atFrame, seekStretch, frameRate, transport, setSearchParams]);
  useEffect(() => {
    if (!syncRequest || !production || !worldArtifacts || !pictureTrack) return;
    const reviews = production.returnSyncReviews;
    const row = reviews?.find(item => item.requestId === syncRequest && item.decision.kind === "repair");
    const clip = row && pictureTrack.clips.find(item => item.id === row.interval.clipId);
    const take = row && production.takes.find(item => item.id === row.interval.takeId);
    const review = take && clip?.source.kind === "shot" && topviewReturnReview(production, take, clip.source.shotId, worldArtifacts);
    const reading = searchParams.get("repair") === "reading";
    if (review && row && clip && reviews && review.decision.request.sceneId === searchParams.get("scene")) {
      const frame = syncRepairFrame(review, reviews, syncRequest, clip);
      if (frame !== null && reading) {
        const target = !remote && syncRepairReading(production, review.decision.request.sceneId, row.interval, frame);
        if (target) {
          transport.setPlaying(false);
          transport.seek(frame / frameRate);
          setRightOpen(false);
          setLibraryAsk(ask => ({ filter: "audio", serial: (ask?.serial ?? 0) + 1, reading: target }));
          setLibraryOpen(true);
        }
      } else if (frame !== null) {
        transport.setPlaying(false);
        locateClip(clip.id, frame);
      }
    }
    setSearchParams(params => { params.delete("syncReview"); params.delete("repair"); return params; }, { replace: true });
  }, [syncRequest, production, worldArtifacts, pictureTrack]);
  /** A check's Show: the playhead to the clip it is about, on whichever track that is. Nothing is selected or written. */
  const showCheckedClip = (clipId: string) => {
    const clip = editableTimeline?.tracks.flatMap((track) => track.clips).find((candidate) => candidate.id === clipId);
    if (!clip) return;
    if (outsideOpenScene(clip.startFrame)) openWholeFilm();
    transport.seek(clip.startFrame / frameRate);
    queueMicrotask(() => document.querySelector<HTMLElement>(`[data-clip="${clipId}"]`)?.scrollIntoView?.({ block: "nearest", inline: "center" }));
  };
  const onTrackDrop = (drop: TrackDrop) => {
    const artifact = artifacts.find((candidate) => candidate.id === drop.artifactId);
    if (artifact) placeArtifact(artifact, drop.trackId, drop.frame);
  };
  /** An explicit draft from speech (SPEC-038 R-25): fenced like every other write. */
  const transcribe = (trackId: TimelineTrackId, language: string) => {
    if (effectReview.active) return;
    if (!worldId || !prodId || timelineRevision === null || commandPending) return;
    setTimelineCommandError(null);
    setInFlight({ revision: timelineRevision, since: Date.now(), patient: true });
    sendTimelineTranscribe(worldId, prodId, timelineRevision, trackId, language);
  };
  const selectedAction = (action: "split" | "duplicate" | "delete" | "ripple") => {
    if (selectedEffect) {
      const clipId = selectedEffect.id as TimelineClipId;
      if (action === "split") sendCommands([{ kind: "effect-split", clipId, atFrame: playheadFrame, newClipId: mintClipId() }], "Split effect");
      else if (action === "duplicate") {
        const newClipId = mintClipId();
        pendingSelect.current = newClipId;
        sendCommands([{ kind: "effect-duplicate", clipId, newClipId, newLineageId: `ef_${ulid()}`,
          startFrame: selectedEffect.startFrame + selectedEffect.durationFrames, seed: crypto.getRandomValues(new Uint32Array(1))[0]! }], "Duplicate effect");
      } else if (action === "delete") sendCommands([{ kind: "effect-remove", clipId }], "Remove effect");
      return;
    }
    if (action === "delete" && selectedCueId !== null) {
      sendCommands([{ kind: "delete-cue", cueId: selectedCueId as `cu_${string}` }], "Delete subtitle");
      return;
    }
    // Several titles: Delete removes them all as one revision and one Undo. Nothing else acts on
    // several; a Delete that did nothing with three titles marked would read as broken.
    if (activeSelection?.kind === "texts") {
      if (action === "delete") sendCommands(allClips.filter(({ clip }) => selectedTextIds.has(clip.id)).map(({ clip }) => ({ kind: "delete" as const, clipId: clip.id })), "Delete clips");
      return;
    }
    const target = selectedAny?.clip ?? selectedPictureClip;
    if (!target) return;
    const clipId = target.id;
    if (action === "split") sendCommands([{ kind: "split", clipId, atFrame: playheadFrame, newClipId: mintClipId() }], "Split at the playhead");
    else if (action === "duplicate") sendCommands([{ kind: "duplicate", clipId, newClipId: mintClipId() }], "Duplicate clip");
    else if (action === "delete") sendCommands([{ kind: "delete", clipId }], "Delete clip");
    else sendCommands([{ kind: "ripple-delete", clipId }], "Ripple delete clip");
  };

  /*
   * Editor shortcuts (SPEC-039 R-17): Space plays outside text fields, Undo and Redo follow the
   * platform, and Delete removes the selection when focus is not already on a clip that handles
   * its own keys. Every one of them has a labelled control in the toolbar.
   */
  /*
   * The banner (R-46): the last assembly Arke made, with its notes behind `what it did`, until
   * it is hidden; the empty start until something is placed; the song's anchors for a spine.
   * Nothing is said about a cut a person built — the timeline is its own account.
   */
  const found = timelineState.status === "ready" ? assemblyEntry(timelineState.timeline) : null;
  const assembly = found?.entry ?? null;
  const noticeKey = found === null ? null : `${found.index}:${found.entry.label}`;
  /** Choose the song (issue 3088): the Library, on Audio, where each sound file offers Use as the song. */
  const chooseSong = () => {
    setLibraryAsk((ask) => ({ filter: "audio", worldFiles: true, serial: (ask?.serial ?? 0) + 1 }));
    setRightOpen(false);
    setLibraryOpen(true);
    queueMicrotask(() => focusFirstControl(libraryPanelRef.current));
  };
  const makeSong = (artifact: ArtifactSidecar) => {
    if (!worldId || !prodId || !production) return;
    const next = songCommand(production.spine, artifact.id);
    if (next !== null) sendSpineCommand(worldId, prodId, next.baseRevision, next.command);
  };
  /*
   * Mark N sections from the scenes (issue 3100): setup gave each scene its place in the song, and
   * once the song is the master those places can become its sections with one press. Offered only
   * while the song has none, so it never adds to sections somebody placed.
   */
  const sectionsOffer = production
    ? sectionsFromScenes(production, world?.artifacts.find((artifact) => artifact.id === production.spine?.trackArtifactId)?.mediaInfo?.durationSec)
    : null;
  const markSections = () => {
    if (!worldId || !prodId || sectionsOffer === null) return;
    sendSpineCommand(worldId, prodId, sectionsOffer.baseRevision, sectionsOffer.command);
  };
  // Compact layouts hide the scene notice. A phone keeps the whole film
  // open, so name the target explicitly without changing the trim scope.
  const readLayouts = useMemo(() => {
    if (!animatic || !production) return [];
    const selected = new Set(Object.values(production.performanceReview.selections)
      .filter(item => item.performanceId).map(item => item.target.sceneId));
    const candidates = openScene ? [openScene] : compact ? openEpisode?.scenes ?? scenes : [];
    return candidates.filter(scene => !scene.stretch && scene.shots && selected.has(scene.sceneId));
  }, [animatic, production, openScene, compact, openEpisode, scenes]);
  const showReadLayouts = compact && readLayouts.length > 0 && !selectedTimed && !selectedTransition;
  const pendingReads = useMemo(() => {
    const pending = new Set<string>();
    if (!inspectingAnimatic || !production || !editableTimeline) return pending;
    const placed = new Set(editableTimeline.tracks.flatMap(track => track.clips.flatMap(({ source }) =>
      source.kind === "performance" ? [source.performanceId] : [])));
    for (const { target, performanceId } of Object.values(production.performanceReview.selections)) {
      if (performanceId && !placed.has(performanceId)) pending.add(target.sceneId);
    }
    return pending;
  }, [inspectingAnimatic, production, editableTimeline]);
  let notice: React.ReactNode = null;
  if (openScene !== null && openScene.stretch === null) {
    // The scene opened is set up but not on the timeline: its shots wait as ghosts below (293e).
    const shots = openScene.planned.length, taken = openScene.planned.filter((shot) => shot.picture !== null).length;
    notice = (
      <div className="fy-cutnotice" data-testid="scene-notice">
        <span className="fy-cutnotice__mark" aria-hidden="true"><Film size={12} /></span>
        <strong>{openScene.title} is not on the timeline yet.</strong>
        <span className="fy-cutnotice__hint">
          {shots} shot{shots === 1 ? "" : "s"}, {taken === shots ? (shots === 1 ? "its take accepted." : "a take accepted for each.") : `${taken} with a take.`}
        </span>
        <span className="fy-h1row__push" />
        {!compact && readLayouts.length > 0 &&
          <Button size="sm" className="fy-cutnotice__reads" variant="secondary" disabled={commandsDisabled || shots === 0}
            onClick={() => setReviewLayout({ sceneId: openScene.sceneId, again: false })}>Review layout with reads</Button>}
        <Button size="sm" variant="primary" className="fy-cutnotice__act" disabled={commandsDisabled || shots === 0} onClick={() => layOutScene(openScene.sceneId)}>
          Lay out {shots} shot{shots === 1 ? "" : "s"}
        </Button>
      </div>
    );
  } else if (production && wantsSong(production)) {
    // A music video is cut to its song, so its absence is said before anything else (issue 3088).
    notice = (
      <div className="fy-cutnotice" data-testid="song-notice">
        <span className="fy-cutnotice__mark" aria-hidden="true"><MusicMark size={12} /></span>
        <strong>No song yet.</strong>
        <span className="fy-h1row__push" />
        <button type="button" onClick={chooseSong}>Choose the song</button>
      </div>
    );
  } else if (sectionsOffer !== null && sectionsHidden !== prodId) {
    notice = (
      <div className="fy-cutnotice" data-testid="sections-notice">
        <span className="fy-cutnotice__mark" aria-hidden="true"><MusicMark size={12} /></span>
        <strong>No sections yet.</strong>
        <span className="fy-h1row__push" />
        {/* Held while a spine command is out: a second would name the revision the first is moving. */}
        <button type="button" disabled={songPending} onClick={markSections}>
          Mark {sectionsOffer.count} section{sectionsOffer.count === 1 ? "" : "s"} from the scenes
        </button>
        <button type="button" className="fy-cutnotice__hide" aria-label="Hide" onClick={() => setSectionsHidden(prodId ?? null)}>
          &times;
        </button>
      </div>
    );
  } else if (assembly !== null && noticeKey !== noticeHidden) {
    const shots = assembly.clips.filter((change) => change.before === null && change.after !== null && change.after.source.kind === "shot");
    // A gap is what the cut resolver draws as one — a take without media is a gap however the selection reads.
    const unplayable = new Set((cut?.entries ?? []).filter((entry) => entry.media === null).map((entry) => entry.shot.id));
    const gaps = shots.filter((change) => change.after!.source.kind === "shot" && unplayable.has(change.after!.source.shotId)).length;
    const beds = assembly.clips.some((change) => change.before === null && change.after?.source.kind === "artifact");
    const cues = assembly.cues.some((change) => change.before === null && change.after !== null);
    const parts = [`${assembly.label}: ${shots.length - gaps} of ${shots.length} shot${shots.length === 1 ? "" : "s"}`];
    if (beds) parts.push("laid the bed");
    if (cues) parts.push("conformed the subtitles");
    notice = (
      <div className="fy-cutnotice" data-testid="assembly-notice">
        <span className="fy-cutnotice__mark" aria-hidden="true"><Sparkle size={12} /></span>
        <strong>{parts.length === 1 ? `${parts[0]}.` : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}.`}</strong>
        <span className="fy-h1row__push" />
        <button type="button" aria-expanded={didOpen} aria-controls="assembly-did" onClick={() => setDidOpen((open) => !open)}>
          what it did
        </button>
        <button type="button" className="fy-cutnotice__hide" aria-label="Hide" onClick={() => setNoticeHidden(noticeKey)}>
          &times;
        </button>
        {didOpen && (
          <ul className="fy-cutnotice__did" id="assembly-did">
            {(assembly.notes ?? []).map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </div>
    );
  } else if (spineCut) {
    notice = (
      <div className="fy-cutnotice">
        <span className="fy-cutnotice__mark" aria-hidden="true"><Sparkle size={12} /></span>
        <strong>{`Arke assembled ${spineCut.segments.filter((segment) => segment.kind === "clip").length} picture anchors on the track.`}</strong>
      </div>
    );
  } else if (editableTimeline !== null && allClips.length === 0 && !commandPending && !songMissing) {
    notice = (
      <div className="fy-cutnotice" data-testid="empty-notice">
        <span className="fy-cutnotice__mark" aria-hidden="true"><Sparkle size={12} /></span>
        <strong>This cut starts empty.</strong>
        <span className="fy-cutnotice__hint">Add to the Library and place, or ask Arke.</span>
        <span className="fy-h1row__push" />
        <button type="button" disabled={commandsDisabled} onClick={() => setPickerOpen(true)}>
          Add to the library
        </button>
      </div>
    );
  }
  const severalTitles = activeSelection?.kind === "texts";
  const canAddText = !commandsDisabled && editableTimeline !== null;
  const shortcuts = useRef({ canUndo, canRedo, selectedPictureClip: selectedTimed, selectedCueId, severalTitles, commandsDisabled: selectionCommandsDisabled, keysOpen, canAddText, canSplit });
  shortcuts.current = { canUndo, canRedo, selectedPictureClip: selectedTimed, selectedCueId, severalTitles, commandsDisabled: selectionCommandsDisabled, keysOpen, canAddText, canSplit };
  const zoomBy = (delta: number) => setZoom((current) => Math.min(4, Math.max(1, Math.round((current + delta) * 2) / 2)));
  const deselect = (): boolean => {
    // Panes and dialogs own Escape first; the selection is only cleared when nothing else is open.
    if (keysOpen || document.querySelector(".fy-clipmenu, .fy-editordialog, dialog[open]")) return false;
    if (libraryOpen && editorMediaMatches(LIBRARY_DRAWER_QUERY)) return false;
    if (rightOpen && editorMediaMatches("(max-width: 899px)")) return false;
    if (activeSelection === null) return false;
    setSelected(null);
    return true;
  };
  // Space at a scene's end plays it again from its top rather than on into the next (293c).
  const toggle = () => {
    const from = sceneRange ? playFrom(transport.timeRef.current, filmSec, sceneRange) : null;
    if (!transport.playing && from !== null) transport.seek(from);
    transport.setPlaying((playing) => !playing);
  };
  const shortcutActions = useRef({ sendHistory, selectedAction, toggle, zoom: zoomBy, keys: () => setKeysOpen((open) => !open), deselect, setTool, addText, split: splitAtPlayhead });
  shortcutActions.current = { sendHistory, selectedAction, toggle, zoom: zoomBy, keys: () => setKeysOpen((open) => !open), deselect, setTool, addText, split: splitAtPlayhead };
  useEffect(() => {
    if (startCut) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (typingTarget(event.target)) return;
      const meta = event.ctrlKey || event.metaKey;
      const key = event.key;
      const state = shortcuts.current;
      const actions = shortcutActions.current;
      // The key that opened the keys sheet closes it; every other sheet owns the keyboard while
      // it is up (R-5), so Delete behind the export sheet deletes nothing.
      if (state.keysOpen && key === "?" && !meta) {
        actions.keys();
        event.preventDefault();
        return;
      }
      if (document.querySelector(".fy-editordialog, dialog[open]") !== null) return;
      if (event.key === " " && interactiveTarget(event.target)) return;
      if (meta && (key === "z" || key === "Z")) {
        if (event.shiftKey ? state.canRedo : state.canUndo) actions.sendHistory(event.shiftKey ? "redo" : "undo");
      } else if (meta && (key === "y" || key === "Y")) {
        if (state.canRedo) actions.sendHistory("redo");
      } else if (key === " " && !meta) {
        actions.toggle();
      } else if ((key === "+" || key === "=") && !meta) {
        actions.zoom(0.5);
      } else if ((key === "-" || key === "_") && !meta) {
        actions.zoom(-0.5);
      } else if (key === "?" && !meta) {
        actions.keys();
      } else if ((key === "v" || key === "b" || key === "h" || key === "V" || key === "B" || key === "H") && !meta && !event.altKey) {
        const lower = key.toLowerCase();
        actions.setTool(lower === "v" ? "select" : lower === "b" ? "blade" : "hand");
      } else if ((key === "t" || key === "T") && !meta && !event.altKey) {
        // Add text (turn 277 rule 2). The typing guard above keeps a T typed into Words, a
        // number or Arke's composer from adding a title.
        if (state.canAddText) actions.addText();
        else return;
      } else if ((key === "s" || key === "S") && !meta && !event.altKey) {
        // S splits from anywhere, as the Split press does. A clip, cue or effect in focus owns its
        // own S: one that would not split (the playhead outside an audio clip) splits nothing behind it.
        if (event.target instanceof HTMLElement && event.target.closest("[data-clip], [data-cue], .fy-effect-clip")) return;
        if (state.canSplit && !state.commandsDisabled) actions.split();
        else return;
      } else if (key === "Escape" && !meta) {
        if (!actions.deselect()) return;
      } else if ((key === "Delete" || key === "Backspace") && !meta) {
        // A clip in focus handles its own Delete, except one of several selected titles, which
        // leaves it here so every one of them goes in one batch.
        if (event.target instanceof HTMLElement && event.target.closest("[data-clip], [data-cue]") && !(state.severalTitles && event.target.closest("[data-clip]"))) return;
        if (state.severalTitles && !state.commandsDisabled) actions.selectedAction("delete");
        else if ((state.selectedPictureClip || state.selectedCueId !== null) && !state.commandsDisabled) actions.selectedAction(event.shiftKey ? "ripple" : "delete");
        else return;
      } else {
        return;
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [startCut]);

  const laneCount = shownTimeline ? shownTimeline.tracks.length : spineCut ? 2 : 1;
  const totalFrames = Math.max(
    secondsToFrames(totalSec, frameRate),
    views.reduce((end, view) => Math.max(end, view.clip.startFrame + view.clip.durationFrames), 0),
    ...(shownTimeline?.tracks
      .filter((track) => track.kind === "picture")
      .flatMap((track) => track.clips.map((clip) => clip.startFrame + clip.durationFrames)) ?? []),
  );
  const laneGutter = compact ? (phone ? 44 : 146) : LANE_GUTTER_PX;
  /**
   * A scene open in the Cut: its stretch of the lanes fitted to the width (293c). A hook, so it runs
   * before the rough-cut start returns early: after it, the first edit that leaves the start screen
   * rendered one hook more than the render before and React stopped the Cut.
   */
  const sceneWindow = useSceneWindow(touchLanes.canvas, openWindow, { totalFrames, zoom, gutter: laneGutter, visible: canvasVisible });
  laneFactor.current = sceneWindow.factor;
  if (startCut) {
    const openEditor = () => setSearchParams({ editor: "full" });
    return <RoughCutStart key={`${worldId}/${prodId}`} production={production} disabled={commandsDisabled}
      error={timelineCommandError} onApprove={(commands) => sendCommands(commands, "Assemble rough cut")}
      onOpen={openEditor} {...(remote ? {} : { onImport: () => { importMedia("append"); openEditor(); } })} />;
  }
  const importsInFlight = pendingImports.filter((pending) => pending.failures === null);
  // On a phone the timeline stays on the whole film. Inspect the scene
  // under the playhead without changing the scope of trims or playback.
  // Playback stops just past the last frame. Keep that frame available for review.
  const reviewFrame = phone && playheadFrame > 0 && playheadFrame === secondsToFrames(filmSec, frameRate)
    ? playheadFrame - 1 : playheadFrame;
  const timingScene = phone && inspectingAnimatic ? scenes.find(({ stretch }) =>
    stretch && stretch.startFrame <= reviewFrame && reviewFrame < stretch.endFrame) : openScene;
  // Missing pictures can prevent an animatic capture. The Cut still
  // knows the scene's current position, even after an earlier edit.
  const stretch = timingScene?.stretch;
  const sceneFrame = stretch && stretch.startFrame <= reviewFrame && reviewFrame < stretch.endFrame
    ? reviewFrame - stretch.startFrame : null;
  const timing = inspectingAnimatic && timingScene && production && worldArtifacts && <TakeTimingPreview key={timingScene.sceneId}
    previewError={renderError} stretch={timingScene.stretch}
    slug={slug} pauseCut={() => transport.setPlaying(false)}
    onInspectPicture={id => { selectPicture(id); if (phone) setRightOpen(true); }}
    onReviewLayout={() => setReviewLayout({ sceneId: timingScene.sceneId, again: true })}
    onPlaceReadings={stretch && pendingReads.has(timingScene.sceneId)
      ? () => setReviewLayout({ sceneId: timingScene.sceneId, again: false }) : undefined}
    playing={transport.playing}
    onCommands={sendCommands}
    sceneId={timingScene.sceneId} worldId={worldId!} urlFor={urlFor} sceneFrame={sceneFrame}
    disabled={commandsDisabled || remote || draft !== null || !!timelineError}
    production={production} artifacts={worldArtifacts} readLabels={readLabels} onSeek={seconds => transport.seek(seconds)} />;
  const animaticToggle = animaticKey && <Button size="sm" aria-pressed={inspectingAnimatic} variant={inspectingAnimatic ? "primary" : "secondary"}
    title={renderError ? "Find the shots and empty frames that need repair." : "Preview drawings and Stage blockouts with the Cut’s sound. Export stays unchanged."}
    onClick={() => setAnimaticFor(inspectingAnimatic ? null : animaticKey)}>Animatic</Button>;
  const picturePending = importsInFlight.find((pending) => typeof pending.destination === "number");
  const pendingSlot = picturePending ? { frame: picturePending.destination as number, label: picturePending.files[0]?.name ?? "import" } : null;
  const pendingLaneSlots = importsInFlight.flatMap((pending) =>
    typeof pending.destination === "object" && "trackId" in pending.destination
      ? [{ trackId: pending.destination.trackId, frame: pending.destination.frame, label: pending.files[0]?.name ?? "import" }]
      : []);

  return (
    <TransitionProvider timeline={shownTimeline} artifacts={world?.artifacts ?? []} disabled={currentCommandsDisabled || !!pictureReview.active || !!effectReview.active || !!transitionReview.pending || !!transitionReview.stale || transitionReview.active?.comparison === "current"} pending={!!transitionReview.active}
      selected={selectedTransition} select={setSelectedTransition} send={sendCommands} transport={transport} adjustedKeys={transitionReview.active?.version.sticky.map(value => value.key)} onBatchChange={setTransitionBatchOpen}
      onInspect={(openingPicker) => { setSelected(null); setDetailTab("inspector"); if (!openingPicker || !phone) { revealDetails(); setRightOpen(true); } }}>
    <CutTouchContext.Provider value={{ snap, toggleSnap: () => setSnap(value => !value), openLane: setLaneOpen }}>
    <div className="fy-cutcols" data-screen="cut" data-phone={phone || undefined} data-compact={compact || undefined} data-transition-panel={portraitPhone && rightOpen && (!!selectedTransition || transitionBatchOpen) || undefined}
      style={{ "--cut-aspect": (production?.meta.aspect ?? "16:9").replace(":", "/"), "--cut-zoom": zoom } as CSSProperties}
      // A lane or the Library that took or refused the drag has spoken (issue 1035): its
      // dropEffect stands. What is left is a file over the chrome, which appends — while the
      // record can take it; otherwise the cursor must not promise a copy nothing will make.
      onDragOver={event => {
        if (event.defaultPrevented || commandsDisabled || !Array.from(event.dataTransfer.types).includes("Files")) return;
        if (remote) { event.preventDefault(); event.dataTransfer.dropEffect = "none"; return; }
        event.preventDefault(); event.dataTransfer.dropEffect = "copy";
      }}
      onDrop={event => {
        if (event.defaultPrevented || commandsDisabled || !event.dataTransfer.files?.length) return;
        if (remote) { event.preventDefault(); setTimelineCommandError("Import media on the desktop app."); return; }
        event.preventDefault(); importMedia("append", Array.from(event.dataTransfer.files));
      }}>
      <ArtifactPanel
        score={!remote && worldId && slug && world && production && editableTimeline && productionShape(production.meta).medium === "video" ?
          <CutScore key={worldId + "/" + prodId} worldId={worldId} slug={slug} production={production} timeline={editableTimeline}
            sessions={world.benchSessions ?? []} artifacts={world.artifacts} transport={transport} playhead={playheadFrame}
            filmSec={previewPlan?.totalSec ?? 0} disabled={commandsDisabled} fence={fence ?? ""}
            onMonitor={monitor} onCommands={sendCommands} /> : null}
        transitions={<TransitionLibrary />}
        effects={<EffectLibrary timeline={effectTimeline} frameRate={frameRate} pictureDurationFrames={secondsToFrames(filmSec, frameRate)}
          selectedPictureId={selectedAny?.track.kind === "picture" ? selectedAny.clip.id : null} playheadFrame={playheadFrame}
          disabled={effectCommandsDisabled} onCommands={sendCommands} onCreated={selectEffect}
          onSuggest={effectReview.active ? undefined : () => setArrangementOpen(true)} />}
        worldId={worldId}
        artifacts={world?.artifacts ?? []}
        sheets={world?.sheets ?? []}
        slug={slug}
        production={production}
        timeline={editableTimeline}
        playheadFrame={playheadFrame}
        usedArtifactIds={usedArtifactIds}
        usedShotIds={usedShotIds}
        library={libraryItems}
        linkName={linkName}
        fileKinds={fileKinds}
        pendingImports={pendingImports}
        onDismissImport={(requestId, index) => setPendingImports((current) => current.flatMap((pending) => {
          if (pending.requestId !== requestId) return [pending];
          // One row, not the request: a batch with several failures keeps the others until each is read.
          const files = pending.files.filter((_, at) => at !== index);
          if (files.length === 0) return [];
          const failures = pending.failures === null ? null : pending.failures
            .filter((failure) => failure.index !== index)
            .map((failure) => (failure.index > index ? { ...failure, index: failure.index - 1 } : failure));
          return [{ ...pending, files, failures }];
        }))}
        onOpenPicker={editableTimeline !== null && !commandsDisabled ? () => setPickerOpen(true) : null}
        onAddLine={editableTimeline !== null && !commandsDisabled ? placeVoiceTake : null}
        onAddArtifact={commandsDisabled ? null : appendArtifact}
        onPlaceAtPlayhead={commandsDisabled ? null : placeAtPlayhead}
        worlds={worlds}
        onBorrow={commandsDisabled ? null : borrow}
        productions={world?.productions ?? []}
        onBorrowTake={commandsDisabled ? null : borrowTake}
        onOverlayArtifact={commandsDisabled ? null : artifact => placeArtifact(artifact, null, playheadFrame, { kind: "picture" })}
        onUseAsSong={songPending ? null : makeSong}
        filterRequest={libraryAsk}
        onRemoveFromLibrary={commandsDisabled ? null : removeFromLibrary}
        onImport={commandsDisabled || remote ? null : files => importMedia("library", files)}
        onAddShot={editableTimeline !== null && !commandsDisabled ? placeShot : null}
        onAppendShot={editableTimeline !== null && !commandsDisabled ? id => placeShot(id, pictureTrack ? trackEndFrame(pictureTrack) : 0) : null}
        onLocate={locateClip}
        initialFilter={libraryFilter}
        open={libraryOpen}
        onClose={() => {
          setLibraryOpen(false);
          if (editorMediaMatches(LIBRARY_DRAWER_QUERY)) queueMicrotask(() => libraryToggleRef.current?.focus());
        }}
        panelRef={libraryPanelRef}
      />
      <main className="fy-cutmain">
        {phone && <header className="fy-cut-back">
          <button type="button" aria-label="Back to production" onClick={() => navigate(`/w/${worldId}/p/${prodId}`)}><ChevronLeft size={20} /></button>
          <div><span>{production?.meta.title}</span><b>Cut · {cutTime(secondsToFrames(filmSec, frameRate), frameRate).split(".")[0]}</b></div>
          {animaticToggle}
          <Button variant="primary" disabled={!!effectReview.active || !!transitionReview.active || !!pictureReview.active || timelineError !== null || renderError !== null} onClick={() => setExportOpen(true)}><Upload size={16} />Export</Button>
        </header>}
        <header className="fy-cuthead">
          {/* Its icon only, as the Library's own upload press (design turn 293c), so a scene's name has the room. */}
          <button type="button" className="fy-tlbtn fy-cut-import fy-tip" disabled={commandsDisabled || remote} onClick={() => importMedia("append")}
            aria-label={remote ? "Import media on the desktop app" : importing ? "Importing…" : "Import media"}
            data-tip={remote ? "Import media · on the desktop app" : importing ? "Importing…" : "Import media"}><Upload size={12} /></button>
          <button
            ref={libraryToggleRef}
            type="button"
            className="fy-editorpane-toggle fy-editorpane-toggle--library"
            aria-controls="cut-library"
            aria-expanded={libraryOpen}
            onClick={() => {
              const opening = !libraryOpen;
              setRightOpen(false);
              setLibraryOpen(opening);
              if (opening) queueMicrotask(() => focusFirstControl(libraryPanelRef.current));
            }}
          >
            Library
          </button>
          {byScene && production ? (
            <CutTitle compact={compact} scenes={scenes} episodes={episodes} open={openScene} openEpisode={openEpisode} filmFrames={secondsToFrames(filmSec, frameRate)}
              filmShots={storyShotCount(production)} frameRate={frameRate} slug={slug}
              meta={`Whole film · ${clock(filmSec)} · ${scenes.length} scene${scenes.length === 1 ? "" : "s"}`}
              onScene={openSceneById} onEpisode={openEpisodeById} onWhole={openWholeFilm} />
          ) : (
            <div className="fy-cuthead__title">
              <h1>{compact ? "Cut" : "The cut"}</h1>
              <span className="fy-cuthead__meta">
                {cutMeta}
                {clipCount > 0 && ` · ${clipCount} clip${clipCount === 1 ? "" : "s"}`}
              </span>
            </div>
          )}
          <span className="fy-h1row__push" />
          <Button size="sm" onClick={() => setWatchToken((n) => n + 1)}>
            <Play size={12} />
            {openEpisode !== null && sceneRange ? "Watch episode" : sceneRange ? "Watch scene" : "Watch from top"}
          </Button>
          {!phone && animaticToggle}
          <Button size="sm" disabled={!renderPlan?.ok} onClick={() => setScanFrom(transport.time)}>Frame scan</Button>
          <CutChecks items={cutCheckItems} onShow={showCheckedClip} />
          <Button
            size="sm"
            variant="primary"
            disabled={!!effectReview.active || !!transitionReview.active || !!pictureReview.active || timelineError !== null || (renderError !== null && !sceneOnlyExport)}
            onClick={() => setExportOpen(true)}
          >
            <Download size={12} />
            {sceneOnlyExport ? "Export scene" : "Export film"}
          </Button>
          <button
            ref={rightToggleRef}
            type="button"
            className="fy-editorpane-toggle fy-editorpane-toggle--right"
            aria-controls="cut-right-pane"
            aria-expanded={rightOpen}
            onClick={() => {
              const opening = !rightOpen;
              setLibraryOpen(false);
              setRightOpen(opening);
              if (opening) queueMicrotask(() => focusFirstControl(rightPanelRef.current));
            }}
          >
            {/* A control that renames itself after whichever tab was last open cannot be
                learned: it read `Inspector` on the day you wanted Arke (turn 122). */}
            Details
          </button>
        </header>
        {/* Beside Arke's assembly banner rather than behind it (SPEC-039 R-46): both are true at once. */}
        {songMissing && (
          <div className="fy-cutnotice" data-testid="song-notice">
            <span className="fy-cutnotice__mark" aria-hidden="true"><Sparkle size={12} /></span>
            <strong>{"The song isn't on the timeline."}</strong>
            <span className="fy-h1row__push" />
            <button type="button" disabled={commandsDisabled} onClick={addSong}>Add the song</button>
          </div>
        )}
        {/* The song's sections as the Studio measured them (issue 3099), until some are marked. */}
        {worldId && prodId && <SongSectionsNotice worldId={worldId} productionId={prodId} spine={production?.spine ?? null} onSeek={transport.seek} />}
        {notice}
        {pictureReview.active && worldId && production && <PictureReviewBar worldId={worldId} production={production} onBack={() => showArke(arkePanel)} />}
        {transitionReview.active && worldId && production && <TransitionReviewBar worldId={worldId} production={production} onBack={() => showArke(arkePanel)} />}
        {effectReview.active && <EffectReviewBar version={effectReview.active.version.number} changes={effectReview.active.version.delta.length}
          comparison={effectReview.active.comparison} busy={effectReview.busy} reason={effectReview.statusReason ?? effectProjection.problem}
          canApply={effectReview.active.version.delta.length > 0 && connection === "open"}
          onCompare={effectReview.compare} onChanges={backToEffectProposal} onRevise={reviseEffectProposal}
          onUpdate={() => effectReview.active && effectReview.update(effectReview.active.ref)}
          onDiscard={() => effectReview.active && effectReview.discard(effectReview.active.ref)}
          onApply={effectReview.apply} onCheckResponse={effectReview.retryRequest} onClose={() => { effectDraft.preview(null); effectReview.close(); }} />}
        {effectReview.state.error && <div className="fy-cuttimeline-error" role="alert">{effectReview.state.error.reason}</div>}
        <div className="fy-cutpreview-wrap" ref={previewWrapRef}>
          {timelineError && <div className="fy-cuttimeline-error">Timeline unavailable · {timelineError}</div>}
          {timelineError === null && renderError !== null && (
            <div className="fy-cuttimeline-error" role="status">
              {sceneOnlyExport ? "Whole film unavailable · Use Export scene" : "Preview and export unavailable"} · {renderError}
            </div>
          )}
          <CutPreview
            compact={compact}
            slug={slug}
            spans={spans}
            totalSec={filmSec}
            restartToken={watchToken}
            range={sceneRange}
            transport={transport}
            cueAt={cueAt}
            cueStyle={cuePlan?.subtitles?.style ?? null}
            plan={viewer.plan}
            pictureUrls={viewer.pictureUrls}
            hidePlay={textSelected && !transport.playing}
            effectControls={effectAuthoring}
            {...(effectAnalysisContext ? { analysisContext: effectAnalysisContext } : {})}
          />
        </div>
        {compact && <div className="fy-cut-clock">
          <code>{cutTime(playheadFrame, frameRate)}</code>
          <span><button type="button" aria-label="Previous frame" onClick={() => transport.seek(transport.timeRef.current - 1 / frameRate)}><FramePrevious size={20} /></button>
            <button type="button" className="fy-cut-clock__play" aria-label={transport.playing ? "Pause" : "Play"} onClick={() => { const from = playFrom(transport.timeRef.current, filmSec, sceneRange); if (!transport.playing && from !== null) transport.seek(from); transport.setPlaying(value => !value); }}>{transport.playing ? <Pause size={22} /> : <Play size={22} />}</button>
            <button type="button" aria-label="Next frame" onClick={() => transport.seek(transport.timeRef.current + 1 / frameRate)}><FrameNext size={20} /></button></span>
          <code>{cutTime(secondsToFrames(filmSec, frameRate), frameRate)}</code>
          <CutLoopControl transport={transport} />
        </div>}
        <section className="fy-timeline" aria-label="Timeline" data-ghost={ghostTimeline !== null ? "true" : undefined}>
          <div className="fy-timeline__toolbar">
            <strong>TIMELINE</strong>
            <span className="fy-timeline__meta">
              {laneCount} lane{laneCount === 1 ? "" : "s"} · {clipCount} clip{clipCount === 1 ? "" : "s"}
            </span>
            {editableTimeline !== null && (
              <span className="fy-timeline__tools" role="group" aria-label="Tools">
                {(
                  [
                    ["select", "Select", "V", Pointer],
                    ["blade", "Blade", "B", Scissors],
                    ["hand", "Hand", "H", Hand],
                  ] as const
                ).map(([value, label, key, Mark]) => (
                  <button
                    key={value}
                    type="button"
                    className="fy-tlbtn fy-tip"
                    data-tip={`${label} · ${key}`}
                    aria-label={label}
                    aria-pressed={tool === value}
                    onClick={() => setTool(value)}
                  >
                    <Mark size={12} />
                  </button>
                ))}
              </span>
            )}
            <span className="fy-h1row__push" />
            {!compact && <span className="fy-timeline__group" role="group" aria-label="Playback">
              <button type="button" className="fy-tlbtn fy-tip" aria-label={transport.playing ? "Pause" : "Play"} data-tip={`${transport.playing ? "Pause" : "Play"} · Space`} onClick={() => {
                const from = playFrom(transport.timeRef.current, filmSec, sceneRange);
                if (!transport.playing && from !== null) transport.seek(from);
                transport.setPlaying(value => !value);
              }}>{transport.playing ? <Pause size={14} /> : <Play size={14} />}</button>
              <CutLoopControl transport={transport} />
            </span>}
            <span className="fy-timeline__group" role="group" aria-label="History">
              <button type="button" className="fy-tlbtn fy-tip" data-tip="Undo · Ctrl+Z" aria-label="Undo" disabled={!canUndo} onClick={() => sendHistory("undo")}>
                <RotateCcw size={12} />
              </button>
              <button type="button" className="fy-tlbtn fy-tip" data-tip="Redo · Ctrl+Shift+Z" aria-label="Redo" disabled={!canRedo} onClick={() => sendHistory("redo")}>
                <RotateCw size={12} />
              </button>
            </span>
            {/*
              One register (issue 1010, U1). Half this strip was glyphs with a tooltip and half
              was words, so the same press cost twice the width depending on which half it landed
              in — and the reader had to learn two ways of being told what a control does. Every
              control here is now a glyph of the same size with the word in its tip.
            */}
            <button type="button" className="fy-tlbtn fy-tip" data-tip="Add audio track" aria-label="Add audio track" disabled={commandsDisabled} onClick={() => editableTimeline && sendCommands([newAudioTrack(editableTimeline)], "Add audio track")}>
              <AudioPlus size={12} />
            </button>
            {/* The two add actions sit together (turn 277 rule 2): one press, one revision. */}
            <button type="button" className="fy-tlbtn fy-tip" data-tip="Add text · T" aria-label="Add text" disabled={commandsDisabled} onClick={addText}>
              <TypeMark size={12} />
            </button>
            {/* The strip names every scene once a film has more than one; the toggle stays for a film of one (293a). */}
            {!showStrip && <button type="button" className="fy-tlbtn fy-tlbtn--toggle fy-tip" data-tip="Scene labels" aria-label="Scene labels" aria-pressed={showScenes} onClick={() => setSceneLabels(value => !(value ?? compact))}>
              <Tag size={12} />
            </button>}
            <span className="fy-timeline__group" role="group" aria-label="Order">
              <button
                type="button"
                className="fy-tlbtn fy-tip"
                data-tip="Move earlier · ["
                aria-label="Move earlier"
                disabled={!!effectReview.active || timelineError !== null || commandPending || selectedPictureIndex <= 0}
                onClick={() => sendPictureMove("earlier")}
              >
                <ChevronLeft size={12} />
              </button>
              <button
                type="button"
                className="fy-tlbtn fy-tip"
                data-tip="Move later · ]"
                aria-label="Move later"
                disabled={
                  !!effectReview.active ||
                  timelineError !== null ||
                  commandPending ||
                  selectedPictureIndex < 0 ||
                  selectedPictureIndex >= orderedPictureClips.length - 1
                }
                onClick={() => sendPictureMove("later")}
              >
                <ChevronRight size={12} />
              </button>
            </span>
            {/* The song clock has no editable record yet (SPEC-037 §2.3): its controls stay
                the ones it can honour rather than buttons that refuse on every press. */}
            {spineCut !== null && timelineState.status === "absent" && (
              <button
                type="button"
                className="fy-tlbtn fy-tip"
                data-tip={sourceFingerprint === null ? "Open on the timeline · measure the master track first" : "Open on the timeline"}
                aria-label="Open on the timeline"
                disabled={!!effectReview.active || commandPending || sourceFingerprint === null || !worldId || !prodId}
                onClick={openOnTimeline}
              >
                <Film size={12} />
              </button>
            )}
            {editableTimeline !== null && (
              <span className="fy-timeline__group" role="group" aria-label="Edit">
                <button
                  type="button"
                  className="fy-tlbtn fy-tip"
                  data-tip={canSplit ? "Split at the playhead · S" : "Move the playhead over a clip to split it"}
                  aria-label="Split"
                  disabled={selectionCommandsDisabled || !canSplit}
                  onClick={splitAtPlayhead}
                >
                  <SplitMark size={12} />
                </button>
                <button type="button" className="fy-tlbtn fy-tip" data-tip="Duplicate · D" aria-label="Duplicate" disabled={selectionCommandsDisabled || !selectedTimed} onClick={() => selectedAction("duplicate")}>
                  <Copy size={12} />
                </button>
                <button type="button" className="fy-tlbtn fy-tip" data-tip="Delete · ⌫" aria-label="Delete" disabled={selectionCommandsDisabled || !selectedTimed && !severalTitles} onClick={() => selectedAction("delete")}>
                  <Trash size={12} />
                </button>
                <button type="button" className="fy-tlbtn fy-tip" data-tip="Ripple delete · ⇧⌫" aria-label="Ripple delete" disabled={commandsDisabled || !selectedAny} onClick={() => selectedAction("ripple")}>
                  <Collapse size={12} />
                </button>
              </span>
            )}
            <button type="button" className="fy-tlbtn fy-tlbtn--toggle fy-tip" data-tip="Snap to clip boundaries" aria-label="Snap" aria-pressed={snap} onClick={() => setSnap((on) => !on)}>
              <Snap size={12} />
            </button>
            {editableTimeline !== null && (
              <button
                type="button"
                className="fy-tlbtn fy-tlbtn--toggle fy-tip"
                data-tip="Duck · Music and Ambience lower under Voice clips"
                aria-label="Duck"
                aria-pressed={editableTimeline.mix.speechFirst}
                disabled={commandsDisabled}
                onClick={() => sendCommands([{ kind: "set-mix", mix: { speechFirst: !editableTimeline.mix.speechFirst } }], editableTimeline.mix.speechFirst ? "Duck off" : "Duck on")}
              >
                <Duck size={12} />
              </button>
            )}
            <button type="button" className="fy-tlbtn fy-tlbtn--help fy-tip" data-tip="Keyboard shortcuts · ?" aria-label="Keyboard shortcuts" aria-pressed={keysOpen} onClick={() => setKeysOpen((open) => !open)}>
              <Help size={12} />
            </button>
            <span className="fy-timeline__zoom" role="group" aria-label="Zoom">
              <button type="button" className="fy-tlbtn fy-tip" data-tip="Zoom out · −" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => zoomBy(-0.5)}>
                <Minus size={11} />
              </button>
              <span className="fy-mono">{zoom.toFixed(1)}×</span>
              <button type="button" className="fy-tlbtn fy-tip" data-tip="Zoom in · +" aria-label="Zoom in" disabled={zoom >= 4} onClick={() => zoomBy(0.5)}>
                <Plus size={11} />
              </button>
            </span>
          </div>
          {timelineCommandError && (
            <div className="fy-timeline__refusal" role="alert">Edit refused · {timelineCommandError}</div>
          )}
          {prodId && <RemoveMusicStatus productionId={prodId} />}
          <div
            className="fy-timeline__canvas"
            ref={touchLanes.canvas}
            style={{ "--cut-pan": `${touchLanes.pan}px` } as CSSProperties}
            onClick={(event) => {
              const target = event.target as HTMLElement;
              /*
               * Moving the transport is not deselecting (Codex review).
               *
               * `preventDefault` on the press stops the compatibility mouse events but not the
               * click, so a press on the ruler or the playhead still arrives here — and cleared
               * the selection. That breaks the one flow the Split button's own tooltip describes:
               * select a clip, bring the playhead inside it, split. The clip was deselected by
               * the act of bringing the playhead there, and Split was disabled by the time it
               * was reached. Pressing empty lane still clears, because that is the gesture this
               * handler is for; the two surfaces that exist to move the clock are not it.
               */
              if (target.closest(".fy-cutseg, .fy-typedclip, .fy-effect-clip, .fy-clipmenu, .fy-trackbtns, .fy-playhead, .fy-scrub")) return;
              setSelected(null);
            }}
          >
            <div className="fy-timeline__zoomwrap" style={{ width: sceneWindow.width ?? `${phone ? 100 : zoom * 100}%` }}>
            {notLaidOut && openScene ? <div className="fy-tracks"><SceneGhosts scene={openScene} slug={slug} /></div> : <>
            <CutScrubber
              totalSec={totalSec}
              frameRate={frameRate}
              transport={transport}
              held={phone}
              gutter={compact ? phone ? 44 : 146 : undefined}
              originSec={openWindow ? openWindow.startFrame / frameRate : 0}
            />
            {/*
              * Pressing the lanes moves the playhead.
              *
              * Every other editor puts the transport where you press, and this one offered only
              * the 24px ruler and the line itself — so reaching a moment meant aiming at a strip
              * above the work rather than at the work. The press is read here and not on each
              * lane because the lanes are seven components and the answer is the same on all of
              * them: whatever owns the press keeps it, and the gap between clips is timeline,
              * which is a time.
              */}
            <div
              className="fy-tracks"
              onPointerDown={(event) => {
                if (phone || pointerIsTouch(event)) return;
                if (event.button !== 0 || tool !== "select") return;
                if ((event.target as HTMLElement).closest(LANE_PRESS_OWNERS) !== null) return;
                // The canvas already clears the selection on a click in empty space; doing it
                // here too keeps the two agreeing when the press becomes a drag and no click
                // follows it.
                setSelected(null);
                seekFromLane(event);
              }}
            >
              {totalSec > 0 && <CutPlayhead totalSec={totalSec} frameRate={frameRate} transport={transport} tool={tool} held={phone} gutter={compact ? phone ? 44 : 146 : undefined} />}
              {editableTimeline && production && subtitleTracksOf(editableTimeline).length > 0 ? (
                subtitleTracksOf(editableTimeline).map((track) => (
                  <SubtitleTrackRow
                    key={track.id}
                    track={track}
                    totalFrames={totalFrames}
                    frameRate={frameRate}
                    production={production}
                    selectedCueId={selectedCueId}
                    onSelectCue={selectCue}
                    onCommands={sendCommands}
                    disabled={commandsDisabled}
                    playheadFrame={playheadFrame}
                  />
                ))
              ) : compact ? null : (
                <EmptyEditorTrack label="Subtitles" detail={editableTimeline ? "Add a subtitle track in the Inspector" : "No subtitle track yet"} kind="subtitles" />
              )}
              {production && cut ? (
                spineCut ? (
                  <SpineCutTrack
                    slug={slug}
                    cut={spineCut}
                    selectedShotId={activeSelection?.kind === "picture" ? activeSelection.id : null}
                    onSelectShot={selectPicture}
                  />
                ) : shownTimeline ? (
                  <>
                    <TransitionTouchJoins />
                    {showStrip ? (openScene !== null && openStretch !== null
                      ? <SceneCaps {...sceneNeighbours(scenes, openScene)} open={openScene} slug={slug} viewWidth={sceneWindow.viewWidth} gutter={laneGutter} onScene={openSceneById} />
                      : <SceneStrip scenes={scenes} totalFrames={totalFrames} frameRate={frameRate} slug={slug} openId={openScene?.sceneId ?? null} onScene={phone ? null : openSceneById} />)
                      : showScenes && <SceneBands views={views} totalFrames={totalFrames} names={compact ? new Map(production.scenes.map(scene => [scene.number, scene.title])) : undefined} />}
                    <PictureTrack
                      ripple={openWindow !== null}
                      production={production ?? undefined}
                      artifacts={world?.artifacts ?? []}
                      onFileDrop={(files, frame) => importMedia(frame, files)}
                      onScrub={scrubTo}
                      snapFrames={snapFrames}
                      fileKinds={fileKinds}
                      pendingSlot={pendingSlot}
                      timeline={shownTimeline}
                      views={views}
                      slug={slug}
                      totalFrames={totalFrames}
                      frameRate={frameRate}
                      selectedClipId={activeSelection?.kind === "picture" ? activeSelection.id : null}
                      selectedClipIds={selectedTextIds}
                      onSelect={selectPicture}
                      onCommands={sendCommands}
                      onPreview={setDraft}
                      tool={tool}
                      playheadFrame={playheadFrame}
                      disabled={commandsDisabled}
                      mintClipId={mintClipId}
                      sourceLength={sourceLength}
                      {...(worldId && prodId ? { onOpenScene: (sceneId: string) => navigate(`/w/${worldId}/p/${prodId}/scenes/${sceneId}`) } : {})}
                      {...(commandsDisabled
                        ? {}
                        : {
                            onDrop: (drop: { artifactId: string; frame: number }) => {
                              // A Library shot carries `shot:<id>` in the same slot an artifact id would (R-10).
                              if (drop.artifactId.startsWith("shot:")) {
                                placeShot(drop.artifactId.slice(5), drop.frame);
                                return;
                              }
                              const artifact = artifacts.find((candidate) => candidate.id === drop.artifactId);
                              const base = editableTimeline ? basePictureTrack(editableTimeline) : null;
                              if (artifact && base) placeArtifact(artifact, base.id, drop.frame);
                            },
                          })}
                    />
                    <TypedTrackRows
                      production={production ?? undefined}
                      readLabels={readLabels}
                      artifacts={world?.artifacts ?? []}
                      slug={slug}
                      nameOf={nameOf}
                      onScrub={scrubTo}
                      snapFrames={snapFrames}
                      fileKinds={fileKinds}
                      pendingSlots={pendingLaneSlots}
                      onFileDrop={commandsDisabled ? undefined : (files, trackId, frame) => importMedia({ trackId, frame }, files)}
                      timeline={shownTimeline}
                      totalFrames={totalFrames}
                      frameRate={frameRate}
                      selectedClipId={activeSelection?.kind === "picture" ? activeSelection.id : null}
                      selectedClipIds={selectedTextIds}
                      onSelect={selectPicture}
                      onCommands={sendCommands}
                      onPreview={setDraft}
                      disabled={commandsDisabled}
                      sourceLength={sourceLength}
                      onDrop={onTrackDrop}
                      playheadFrame={playheadFrame}
                      mintClipId={mintClipId}
                      tool={tool}
                    />
                  </>
                ) : (
                  <EmptyEditorTrack label="Picture" detail="No picture in this cut" kind="picture" />
                )
              ) : (
                <EmptyEditorTrack label="Picture" detail="Opening accepted takes…" kind="picture" />
              )}
              {effectTimeline && (
                <EffectTrackRows timeline={shownTimeline ?? effectTimeline} totalFrames={totalFrames} frameRate={frameRate}
                  authoringRevision={effectReview.active?.authoringEpoch ?? effectTimeline.revision}
                  selectedEffectId={selectedEffect?.id ?? null} playheadFrame={playheadFrame} disabled={effectCommandsDisabled}
                  onSelect={selectEffect} onCommands={sendCommands} onPreview={effectDraft.preview} onScrub={scrubTo}
                  snapFrames={snapFrames} tool={tool} onCreated={selectEffect} />
              )}
              {editableTimeline && (
                <NewLaneStrip
                  onAdd={compact ? () => setAddLaneOpen(true) : undefined}
                  onDrop={commandsDisabled ? null : dropOnNewLane}
                  onFileDrop={commandsDisabled ? null : (files, laneWidth, x) => importMedia({ newTrack: true, frame: stripFrame(laneWidth, x) }, files)}
                  fileKinds={fileKinds}
                />
              )}
            </div>
            </>}
            </div>
          </div>
          <div className="fy-cutfoot">
            <span className="fy-mono fy-cutfoot__note">
              {production && timelineState.status === "ready"
                ? `saved timeline · revision ${timelineState.timeline.revision} · ${productionFrameRate(production.meta)} fps`
                : mediaOnly
                  ? "the cut is what you placed — nothing recomputes it; the clips themselves are the record"
                  : "the cut starts empty — the first placement saves it as the timeline"}
            </span>
            <span className="fy-mono">
              {openScene !== null
                // A scene open counts its own shots, and its own gaps (293c, 293e).
                ? `${openScene.placed} of ${openScene.shots} shots placed${openStretch === null ? "" : ` · ${sceneGaps} gap${sceneGaps === 1 ? "" : "s"}`}`
                : openEpisode !== null
                ? `${openEpisode.placed} of ${openEpisode.shots} shots placed · ${openEpisode.scenes.filter((scene) => scene.stretch !== null).length} of ${openEpisode.sceneCount} scenes`
                : spineCut
                ? `${spineCut.segments.filter((seg) => seg.kind === "clip").length} of ${spineCut.segments.filter((seg) => seg.kind !== "black").length} anchors covered`
                : mediaOnly
                  ? ""
                  : cut
                    ? `${cut.covered} of ${storyShotCount(production)} shots placed · ${cut.gaps} gap${cut.gaps === 1 ? "" : "s"}`
                    : ""}
            </span>
            {rippleNote !== null && rippleNote.revision !== timelineRevision && (
              <span className="fy-mono fy-cutfoot__ripple" role="status">{rippleLine(rippleNote, frameRate, filmSec)}</span>
            )}
            <span className="fy-h1row__push" />
            {/* How the cut differs from the story is the film's to say, not one scene's. */}
            {openScene === null && openEpisode === null && drift && (drift.reordered || drift.missing.length > 0 || drift.repeated.length > 0) && (
              <span className="fy-driftchip" role="status">
                <span className="fy-dot fy-dot--warn" />
                {[
                  drift.reordered ? "order differs from the story" : null,
                  drift.missing.length > 0 ? `${drift.missing.length} story shot${drift.missing.length === 1 ? "" : "s"} not in the cut` : null,
                  drift.repeated.length > 0 ? `${drift.repeated.length} repeated` : null,
                ]
                  .filter((part) => part !== null)
                  .join(" · ")}
              </span>
            )}
            {/* What the fold leaves behind (SPEC-037 R-30), by name in the tip: a placement citing a
                file the world has lost is not on the timeline and never will be, and nothing else
                says so before the write logs it. */}
            {edited.dropped.length > 0 && (
              <span className="fy-warnchip" role="status" data-testid="not-carried" title={edited.dropped.join("\n")}>
                <span className="fy-dot fy-dot--warn" />
                {edited.dropped.length} legacy placement{edited.dropped.length === 1 ? "" : "s"} not carried
              </span>
            )}
            {spineCut
              ? spineCut.blackSec > 0 && (
                  <span className="fy-warnchip">
                    <span className="fy-dot fy-dot--warn" />
                    {spineCut.segments.filter((seg) => seg.kind === "black").length} black · {seconds(spineCut.blackSec)} uncovered
                  </span>
                )
              : openScene === null && openEpisode === null && cut && cut.gaps > 0 && (
                  <span className="fy-warnchip">
                    <span className="fy-dot fy-dot--warn" />
                    {cut.gaps} gap{cut.gaps === 1 ? "" : "s"} · {runtimeSeconds(cut.uncoveredSec)} uncovered
                  </span>
                )}
          </div>
        </section>
        {/* The timeline animates with transform and clips overflow; fixed sheets must be its
            siblings or the browser confines them to the timeline instead of the viewport. */}
        <ExportSheet
          open={exportOpen}
          pendingHistory={commandPending ? inFlight.history : undefined}
          openScene={openScene}
          playable={exportPlayable}
          onClose={() => { setExportOpen(false); setExportPlayable(false); }}
          {...(edited.error || editableTimeline?.tracks.some(track => track.clips.length > 0) ? {} : {
            onPrepareAssembly: () => {
              setExportOpen(false);
              setExportPlayable(false);
              setSearchParams(params => { params.delete("export"); params.set("prepareAssembly", "1"); return params; });
            },
          })}
          worldId={worldId}
          prodId={prodId}
          world={world ?? null}
          production={production ?? null}
          timelineState={timelineState}
          onMix={(speechFirst) => sendCommands([{ kind: "set-mix", mix: { speechFirst } }], speechFirst ? "Duck under speech" : "Flat mix")}
          commandsDisabled={commandsDisabled}
        />
        {reviewLayout && production && editableTimeline && worldArtifacts && <SceneLayoutReview
          production={production} timeline={editableTimeline} sceneId={reviewLayout.sceneId} artifacts={worldArtifacts} again={reviewLayout.again}
          addReadings={!!stretch && timingScene?.sceneId === reviewLayout.sceneId && pendingReads.has(reviewLayout.sceneId)}
          onReadings={() => setReviewLayout({ sceneId: reviewLayout.sceneId, again: false })}
          key={String(reviewLayout.again)}
          disabled={commandsDisabled || !inspectingAnimatic || (reviewLayout.again ? timingScene?.sceneId !== reviewLayout.sceneId
            : !pendingReads.has(reviewLayout.sceneId) || (timingScene?.sceneId !== reviewLayout.sceneId &&
              !readLayouts.some(scene => scene.sceneId === reviewLayout.sceneId)))}
          onClose={() => setReviewLayout(null)} onApply={digest => layOutScene(reviewLayout.sceneId, reviewLayout.again, digest)} />}
        <EditorDialog open={preparingAssembly} title="Prepare assembly" subtitle="" width={430} onClose={() => finishPreparation()}>
          {assemblyScene ? <>
            <p>Place scene {assemblyScene.number} · {assemblyScene.title} on the cut in shot order.</p>
            <p>{assemblyScene.ready} of {assemblyScene.shots} shots have media. {assemblyScene.ready < assemblyScene.shots ? "Shots without media will be marked as gaps." : ""}</p>
          </> : <p>The cut has changed or there is no scene with media to assemble.</p>}
          <div className="fy-libpick__foot">
            <button type="button" className="fy-libpick__cancel" onClick={() => finishPreparation()}>Open Cut</button>
            {assemblyScene && <button type="button" className="fy-libpick__confirm" disabled={commandsDisabled || fence === null} onClick={() => finishPreparation(assemblyScene.id)}>Assemble scene</button>}
          </div>
        </EditorDialog>
        {/* The cut's picture a step apart from the playhead, read off the plan the export renders (issue 3356). */}
        <FrameScanSheet open={scanFrom !== null} onClose={() => setScanFrom(null)} plan={renderPlan?.ok ? renderPlan.plan : null} slug={slug}
          fromSec={scanFrom ?? 0} filmSec={renderPlan?.ok ? renderPlan.plan.totalSec : 0} onShow={transport.seek}
          aspect={(production?.meta.aspect ?? "16:9").replace(":", " / ")} />
        <AddToLibraryDialog
          open={pickerOpen}
          production={production ?? null}
          library={libraryItems}
          onClose={() => setPickerOpen(false)}
          onAdd={(added, removed) => {
            changeLibrary(added, removed);
            setPickerOpen(false);
          }}
        />
        <EditorDialog open={requestedPlacement !== null} title="Review timeline placement" onClose={closePlacement}>
          {placementShot && placementTake && pictureTrack ? <>
            <p>Append the selected take for Scene {placementScene?.number} · Shot {placementShot.number}, {placementShot.title}, to Picture at {seconds(trackEndFrame(pictureTrack) / frameRate)}.</p>
            <Button variant="primary" disabled={commandsDisabled} onClick={() => {
              placeShot(placementShot.id, trackEndFrame(pictureTrack), placementTake);
              closePlacement();
            }}>Approve placement</Button>
          </> : <p>The selected take or its destination has changed. Return to shot review to choose a placement.</p>}
          <Button onClick={closePlacement}>Cancel</Button>
        </EditorDialog>
        <EditorDialog open={keysOpen} title="Keyboard" subtitle="press ? to close" onClose={() => setKeysOpen(false)} width={372}>
          <div className="fy-keys">
            {EDITOR_KEYS.map(([key, what]) => (
              <span key={key} className="fy-keys__row">
                <span className="fy-keys__key">{key}</span>
                <span className="fy-keys__what">{what}</span>
              </span>
            ))}
          </div>
        </EditorDialog>
      </main>
      <aside ref={rightPanelRef} className="fy-cutside" id="cut-right-pane" data-open={rightOpen} aria-label="Editor details">
        {portraitPhone && rightOpen && (selectedTransition || transitionBatchOpen) && <TransitionPhoneNavigation onJoin={() => setRightOpen(false)} onArke={() => showArke(() => setArkeOpen(true))} onDone={() => setRightOpen(false)} />}
        <div className="fy-cutside__head">
          <EditorPanelTabs value={detailTab} onChange={tab => tab === "arke" ? showArke(() => setDetailTab("arke")) : setDetailTab(tab)} />
          <button
            type="button"
            className="fy-cutside__close"
            aria-label="Close editor details"
            onClick={() => {
              setRightOpen(false);
              if (editorMediaMatches("(max-width: 899px)")) queueMicrotask(() => rightToggleRef.current?.focus());
            }}
          >
            &times;
          </button>
        </div>
        <EditorSheetSlot sheet={phone && !(portraitPhone && rightOpen && (selectedTransition || transitionBatchOpen))} open={rightOpen}
          title={selectedTransition ? "Transition" : textContext.typefaceList ? "Typeface" : selectedLabel || "Details"} onClose={() => { setRightOpen(false); setTypefaceList(false); }}
          onBack={textContext.typefaceList ? () => setTypefaceList(false) : undefined}
          className={textSheet ? "fy-cut-trim-sheet fy-cut-trim-sheet--text" : "fy-cut-trim-sheet"} style={textSheet && sheetTop !== null ? { top: sheetTop } : undefined}
          footer={<><span>± one frame · {frameRate} fps</span><Button variant="primary" onClick={() => setRightOpen(false)}>Done</Button></>}>
        <div className="fy-cutside__panel fy-cutside__panel--inspect" id="cut-inspector-panel" role={compact ? undefined : "tabpanel"} aria-labelledby={compact ? undefined : "cut-inspector-tab"} hidden={!compact && detailTab !== "inspector"}>
            {showReadLayouts && <div className="fy-layout-reads" role="group" aria-label="Scenes with selected readings">
              {readLayouts.map(scene => <Button key={scene.sceneId} disabled={commandsDisabled} variant="secondary"
                onClick={() => setReviewLayout({ sceneId: scene.sceneId, again: false })}>
                Review layout with reads · {scene.number} · {scene.title}
              </Button>)}
            </div>}
            {effectReview.active && <button type="button" onClick={backToEffectProposal}>Back to proposal · Version {effectReview.active.version.number}</button>}
            {selectedTransition && shownTimeline ? <TransitionInspector /> : effectAuthoring && effectAnalysisContext ? <EffectPanel key={effectAuthoring.effect.id} {...effectAuthoring}
              plan={effectPreviewPlan} scopeLabel={effectReview.active?.comparison === "suggested" ? `Pending · Version ${effectReview.active.version.number}` : "Current"}
              context={effectAnalysisContext} /> : <CutInspector
              worldId={worldId}
              prodId={prodId}
              production={production}
              cut={cut}
              spineCut={spineCut}
              artifacts={world?.artifacts ?? []}
              selection={activeSelection}
              selectedClip={shownSelected?.clip ?? null}
              animaticAudio={animatic && !draft}
              animaticChoice={rehearsalPictures && previewResult?.ok && shownSelected && !draft
                ? previewResult.choices?.get(shownSelected.clip.id) : undefined}
              selectedRead={selectedRead}
              selectedTrack={shownSelected?.track ?? null}
              nameOf={nameOf}
              onScrub={scrubTo}
              timeline={editableTimeline}
              subtitleView={subtitleView}
              onViewSubtitles={setSubtitleChoice}
              onTranscribe={timelineRevision !== null && !commandsDisabled ? transcribe : null}
              savedPictureOrder={timelineState.status === "ready"}
              frameRate={frameRate}
              commandsDisabled={commandsDisabled}
              appearanceDisabled={pictureReview.active ? !pictureReview.connected || pictureReview.checking || !!pictureReview.pending || !!pictureReview.stale || pictureReview.active.comparison !== "suggested" : commandsDisabled}
              appearanceRevision={pictureReview.active?.version.id}
              appearanceScopeLabel={pictureReview.active?.comparison === "suggested" ? "Suggested" : "Current"}
              onCommands={sendCommands}
              onFill={(clipId) => {
                selectPicture(clipId);
                const clip = allClips.find((candidate) => candidate.clip.id === clipId);
                if (clip) transport.seek(clip.clip.startFrame / frameRate);
              }}
              mintClipId={mintClipId}
              sourceLength={sourceLength}
              selectedTexts={shownTexts}
              text={textContext}
              playheadFrame={playheadFrame}
              ripple={openWindow !== null}
              {...(openScene !== null && production ? { scene: <ScenePanel scene={openScene}
                timing={timing}
                facts={sceneFacts({ production, timeline: editableTimeline, scene: openScene, scenes, frameRate, artifacts: worldArtifacts ?? [] })}
                disabled={commandsDisabled}
                onOpenPage={() => navigate(`/w/${worldId}/p/${prodId}/scenes/${openScene.sceneId}`)}
                onLayOutAgain={openStretch === null ? null : () => layOutScene(openScene.sceneId, true)} /> }
                : phone && timingScene && timing ? { scene: <><strong>Scene {timingScene.number} · {timingScene.title}</strong>{timing}</> }
                : openEpisode !== null ? { scene: <EpisodePanel episode={openEpisode} frameRate={frameRate}
                  animatic={animatic && production && worldArtifacts ? { production, artifacts: worldArtifacts,
                    onScene: openSceneById, onSeek: seconds => transport.seek(seconds) } : undefined}
                  onExport={remote ? null : () => setExportOpen(true)} /> } : {})}
            />}
            {compact && !phone && selectedTimed && <div className="fy-cut-detail-actions"><Button disabled={selectionCommandsDisabled || !canSplit} onClick={splitAtPlayhead}><Scissors size={16} />Split</Button><Button disabled={selectionCommandsDisabled} onClick={() => selectedAction("delete")}><Trash size={16} />Delete</Button></div>}
          </div>
        </EditorSheetSlot>
        <EditorSheetSlot sheet={compact} open={arkeOpen} title="Arke" onClose={() => setArkeOpen(false)} className="fy-cut-arke-sheet">
        <div className="fy-cutside__panel fy-cutside__panel--arke" id="cut-arke-panel" role={compact ? undefined : "tabpanel"} aria-labelledby={compact ? undefined : "cut-arke-tab"} hidden={!compact && detailTab !== "arke"}>
            {assembly !== null && (
              <div className="fy-arkenotes" data-testid="arke-notes">
                <div className="fy-cutinspect__eyebrow">{assembly.label.toUpperCase()}</div>
                <ul className="fy-cutnotice__did fy-arkenotes__list">
                  {(assembly.notes ?? []).map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </div>
            )}
            <ProductionConversation
              worldId={worldId}
              productionId={prodId}
              entry={{ kind: "cut", productionId: prodId ?? "" }}
              dock={{ title: "Arke", subject: `${production?.meta.title ?? "production"} · production conversation`, ask: effectAsk ?? undefined, onAsk: setEffectAsk,
                ...(openScene && production && !production.spine && (productionShape(production.meta).kind === "film" || productionShape(production.meta).isEpisodic)
                  ? { prompts: [{ label: "Open film workflow", press: () => navigate(`/w/${worldId}/p/${prodId}/scenes/${openScene.sceneId}?film=Animatic`) },
                    `Check the animatic for ${openScene.title}`, `Prepare a Take Score estimate for ${openScene.title} at 480p`] } : {}) }}
              openingNote="opening production conversation…"
              emptyLine={arkeEmptyLine(production?.editorRequests.length ?? 0)}
              placeholder="Ask Arke about this production…"
              pointsEmpty="Nothing understood yet."
              subject={effectReview.active ? { kind: "effect-arrangement", scope: effectReview.active.family.scope, reviewed: effectReview.active.ref,
                ...(selectedEffect ? { selectedEffectId: selectedEffect.id as TimelineClipId } : {}) }
                : selectedTimed ? { kind: "timeline-clip", clipId: selectedTimed.id as TimelineClipId } : undefined}
              side={
                production && production.editorRequests.length > 0 ? (
                  <EditorRequestCards
                    requests={production.editorRequests}
                    base={editableTimeline}
                    timelineState={timelineState}
                    currentFingerprint={sourceFingerprint}
                    frameRate={frameRate}
                    ghostId={ghostRequestId}
                    onGhost={setGhostRequestId}
                    onDecide={decideRequest}
                    disabled={!!effectReview.active || timelineError !== null || commandPending || !worldId || !prodId}
                  />
                ) : undefined
              }
            />
        </div>
        </EditorSheetSlot>
      </aside>
      {compact && <>
        {!phone && <button type="button" className="fy-cut-arke-rail" onClick={() => showArke(() => setArkeOpen(true))}><Sparkle size={16} /><span>Ask Arke</span></button>}
        <div className="fy-cut-tools" data-picked={phone && selectedTimed !== null || undefined}>
          {phone && selectedTimed && <div className="fy-cut-tools__selection">{textSelected ? <TypeMark size={13} /> : <Film size={13} />}{selectedLabel} · {(selectedTimed.durationFrames / frameRate).toFixed(1)}s</div>}
          {(!phone || !selectedTimed) && <button type="button" onClick={() => setLibraryOpen(true)}><Grid2x2 size={20} /><span>Library</span></button>}
          {/* Below 1100px the timeline's header is hidden, on a phone or a tablet alike, so Add text is a
              tool in the foot after Library (277h), not in the Add lane sheet: R-29 is one action. A
              tablet's foot keeps its tools whatever is selected, as the header it stands in for does. */}
          {(!phone || !selectedTimed) && <button type="button" disabled={commandsDisabled} onClick={addText}><TypeMark size={20} /><span>Text</span></button>}
          <button type="button" disabled={selectionCommandsDisabled || !canSplit} onClick={splitAtPlayhead}><Scissors size={20} /><span>Split</span></button>
          {phone && selectedTimed && <button type="button" onClick={() => setRightOpen(true)}><Columns size={20} /><span>{selectedEffect ? "Inspector" : textSelected ? "Edit" : "Trim"}</span></button>}
          {phone && (timing || showReadLayouts) && !selectedTimed && !selectedTransition &&
            <button type="button" onClick={() => { transport.setPlaying(false); setSelected(null); revealDetails(); setRightOpen(true); }}>
              <Columns size={20} /><span>Details</span>
            </button>}
          {(!phone || selectedTimed) && <><button type="button" disabled={selectionCommandsDisabled || !selectedTimed} onClick={() => selectedAction("duplicate")}><Copy size={20} /><span>Duplicate</span></button>
            <button type="button" disabled={selectionCommandsDisabled || !selectedTimed} onClick={() => selectedAction(phone || selectedEffect ? "delete" : "ripple")}><Trash2 size={20} /><span>{phone || selectedEffect ? "Delete" : "Ripple delete"}</span></button></>}
          {phone && selectedTimed ? <button type="button" onClick={() => document.querySelector<HTMLElement>(`[data-clip="${selectedTimed.id}"]`)?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }))}><More size={20} /><span>More</span></button>
            : <><button type="button" disabled={!canUndo} onClick={() => sendHistory("undo")}><Undo2 size={20} /><span>Undo</span></button><button type="button" disabled={!canRedo} onClick={() => sendHistory("redo")}><Redo2 size={20} /><span>Redo</span></button></>}
          {phone && !selectedTimed && <button type="button" onClick={() => showArke(() => setArkeOpen(true))}><Sparkle size={20} /><span>Arke</span></button>}
          {!phone && <><button type="button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => zoomBy(-.5)}><Minus size={16} /></button><button type="button" aria-label="Zoom in" disabled={zoom >= 4} onClick={() => zoomBy(.5)}><Plus size={16} /></button></>}
        </div>
      </>}
      <LaneSheet track={editableTimeline?.tracks.find(track => track.id === laneOpen) ?? null} baseTrackId={pictureTrack?.id} disabled={commandsDisabled} onCommands={sendCommands} onClose={() => setLaneOpen(null)} />
      {arrangementOpen && worldId && production && editableTimeline && <EffectArrangementDialog
        context={{ worldId, production, artifacts: worldArtifacts ?? [], timeline: editableTimeline }}
        plan={renderPlan?.ok ? renderPlan.plan : null} selectedPictureId={selectedAny?.track.kind === "picture" ? selectedAny.clip.id : null}
        disabledReason={commandsDisabled ? "Return to Current editing before starting another arrangement." : undefined}
        onClose={() => setArrangementOpen(false)} onPrepare={request => {
          setArrangementOpen(false); setEffectAsk({ line: "Suggest an effects arrangement", text: request.text,
            subject: { kind: "effect-arrangement", scope: request.scope }, press: ulid() });
          // The mounted conversation drains its queue while hidden; preparation leaves the panel alone (SPEC-053 R-30).
        }} />}
      <PageSheet open={addLaneOpen} title="Add lane" onClose={() => setAddLaneOpen(false)} className="fy-cut-sheet fy-cut-lane-sheet">
        <button type="button" disabled={commandsDisabled} onClick={() => { if (editableTimeline) sendCommands([newAudioTrack(editableTimeline)], "Add audio track"); setAddLaneOpen(false); }}>Audio</button>
        <button type="button" onClick={() => { setAddLaneOpen(false); setLibraryOpen(true); }}>Picture from Library</button>
        <button type="button" onClick={() => { setSelected(null); setAddLaneOpen(false); setRightOpen(true); }}>Subtitle settings</button>
      </PageSheet>
    </div>
    </CutTouchContext.Provider>
    </TransitionProvider>
  );
}
