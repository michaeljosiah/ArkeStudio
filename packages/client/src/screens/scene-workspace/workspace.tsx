import { ProductionSpend } from "../../components/production-spend.js";
import { SceneBackRow, SceneDock, SceneRenameSheet, useSceneDock } from "./responsive-chrome.js";
import { FOLD_QUERY, useMediaQuery, usePhone } from "../../lib/media-query.js";
import { PageSheet } from "../../components/page-sheet.js";
import { useGlobalChat } from "../../components/global-chat-context.js";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import {
  DEFAULT_SHOT_SEC,
  beatPictureShotId,
  deriveRehearsalLines,
  productionShape,
  sceneBeats,
  scenePlacePlan,
  seasonFindings,
  dramaSpeakerLabel,
  orderedShots,
  type SceneBeat,
  type ArtifactSidecar,
  type ClientMessage,
  type FrameRunState,
  type PackedBoard,
  type ProductionBundle,
  type SceneRecord,
  type WorldBundle,
  type WorldChatSubject,
  tableReadPlanNote,
  UNTITLED_SHOT,
  sceneStretches,
} from "@arke-studio/contracts";
import { productionModel, resolveModel } from "../../components/dispatch-bar.js";
import { initials, seconds } from "../../lib/format.js";
import { mediaUrl } from "../../lib/media.js";
import { sceneSongLine } from "../../lib/song.js";
import {
  frameRunCommand,
  dispatchScenePlanned,
  sendBenchOpenSubject,
  subscribeBenchSubjectOpened,
  subscribePlanResults,
  useClientState,
  useStore,
} from "../../lib/store.js";
import { ProductionConversation, StagedDecision } from "../../components/conversation.js";
import { SceneReview, SceneSynopsis, useBlockDigests } from "../storyboard.js";
import { SceneTitle } from "../../components/fields.js";
import { ScreenSourceNotice } from "../../components/screen-source-notice.js";
import { SceneFlow } from "./flow.js";
import { StoryboardRows, retryForShot, type BeatsView, type ShotScriptDrafts } from "./rows.js";
import { SceneBeatPreview, VoiceLinesControl } from "./beats.js";
import { lineVoices, useTableReadPlan } from "./table-read.js";
import { SelectionProvider, selectedShotId, subjectMatchesBoard, type WorkspaceSubject } from "./selection.js";
import { boardsForScene, shotFramePath, shotHasFrame } from "./boards.js";
import { FrameRunBar, FrameRunBoardFailures, GenerateFramesDialog, frameRunShotState, finalizationRetryJobId } from "./frame-run.js";
import { retryJobFinalization } from "../../lib/store.js";
import { ShotLightbox } from "./lightbox.js";
import { CastPicker, SheetPicture, sceneCast, type CastPickerMode } from "./cast-picker.js";
import { CharacterDialog } from "./character-dialog.js";
import { LocationDialog } from "./location-dialog.js";
import { SceneCamera } from "./scene-camera.js";
import { Button } from "../../components/ui.js";
import { Film, Grid2x2, ImageMark, ListBullet, Maximize2, Minimize2, More, Plus, Timer } from "../../components/icons.js";
import { BoardSheet } from "./board-sheet.js";
import { ScenePreview } from "./preview.js";
import { LazyScenePlan } from "../../components/lazy-plan.js";
import { PlanExportButton } from "./plan-export-button.js";
import { PlansPanel } from "./plans.js";
import { stagedShotChanges, useSceneWriter } from "./scene-writer.js";
import { rememberedLayout, rememberLayout, rememberedSceneView, rememberSceneView } from "../../lib/storyboard-layout.js";
import { SceneScoreRead, scoreDataLine, useSceneScore, type ScoreBook } from "./score.js";
import { pendingScoreProposal } from "../../lib/score-proposal.js";
import { preloadable } from "../../lib/preloadable.js";

// Read opens first. Warm the other Score views after startup (issue 2797).
const SceneScoreDirect = preloadable(() => import("./score-direct.js").then(m => m.SceneScoreDirect));
const SceneScoreSound = preloadable(() => import("./score-sound.js").then((m) => m.SceneScoreSound));
const DirectionSheet = preloadable(() => import("./score-sheet.js").then((m) => m.DirectionSheet));


/**
 * The scene authoring shell (SPEC-029 R-21..R-29), mounted for every scene detail route.
 *
 * Storyboard is the default, with the cast and place above it and Arke beside it (design 138);
 * the Grid is the storyboard's default (turn 145), and List and Grid share the same rows so
 * changing the layout preserves an unfinished edit. The Stage is the shot page's (turn 145).
 *
 * The selection lives HERE, above the tabs, which is the whole of why switching views keeps it
 * (T-18). A per-view selection is unmounted with its view; that is not a bug you can patch
 * inside either view, so the state is hoisted rather than synchronised.
 */
/** The scene page's tabs (turn 292 put the Score first). */
type SceneView = "score" | "storyboard" | "flow" | "plan" | "preview";
const FilmReview = lazy(() => import("./film-review.js"));
const filmTabs = ["Screenplay", "Performances", "Blocking", "Storyboard", "Direction", "Animatic", "Takes"] as const;
type FilmTab = typeof filmTabs[number];

// Optional tool controls load with this part of the scene; they are not launch requirements.
const ToolProgress = lazy(() => import("../tool-progress.js").then(module => ({ default: module.ToolProgress })));

export function SceneWorkspace({
  world,
  production,
  scene,
}: {
  world: WorldBundle;
  production: ProductionBundle;
  scene: SceneRecord;
}) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  // The same digests the strip compares citations against — one hook, cached on the blocks
  // array itself, so mounting this beside anything else costs no second sweep of the script.
  const state = useClientState();
  const connection = useStore().connection;
  const digests = useBlockDigests(scene);
  // `?view=preview` is the shot page's Play from here (turn 145), and `?view=score` or
  // `?view=storyboard` a link into either: the address opens the view once and the choice stays a
  // choice, never a bookmark. A film opens on its Score (turn 292) unless this person last chose the
  // Storyboard; a visual novel has no Score, and opens on its beats.
  const fold = useMediaQuery(FOLD_QUERY);
  const [view, setView] = useState<SceneView>(() => {
    const asked = searchParams.get("view");
    const film = searchParams.get("film");
    if (!production.spine && (productionShape(production.meta).kind === "film" || productionShape(production.meta).isEpisodic)) {
      if (film === "Screenplay" || film === "Direction") return "score";
      if (film === "Storyboard") return "storyboard";
      if (film === "Blocking") return "plan";
    }
    if (asked === "preview" || asked === "storyboard") return asked;
    if (productionShape(production.meta).playsAsBeats) return "storyboard";
    return asked === "score" ? "score" : rememberedSceneView();
  });
  const chooseView = (next: SceneView) => {
    setView(next);
    if (next === "score" || next === "storyboard") rememberSceneView(next);
  };
  // Full screen (SPEC-044 R-37, R-38): session state like the put-away, never written. The view
  // stays where it is in the tree and the page around it steps aside by CSS, so Flow's positions
  // and zoom and the Stage's draft survive the move without a remount.
  const [full, setFull] = useState(false);
  // Full screen belongs to Flow here (R-37; the Stage took its own to the shot page, turn 145): a
  // Flow menu entry that moves the view to Storyboard takes the page out of it.
  const fullscreen = full && view === "flow";
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (event: KeyboardEvent) => {
      // A dialog above the view, or the Flow's own menu, owns its Escape; the page leaves full
      // screen only when nothing does. The menu listens on window, after this document listener.
      if (event.key === "Escape" && document.querySelector("dialog[open], .fy-swcanvas__menu") === null) setFull(false);
    };
    document.addEventListener("keydown", onKey);
    // The production rail and the title bar sit outside this screen and under the overlay:
    // unreachable to the pointer already, and inert so the keyboard cannot tab into what nobody
    // can see.
    const chrome = [...document.querySelectorAll(".fy-prodrail, .fy-titlebar")];
    for (const element of chrome) element.setAttribute("inert", "");
    return () => {
      document.removeEventListener("keydown", onKey);
      for (const element of chrome) element.removeAttribute("inert");
    };
  }, [fullscreen]);
  const [showBoards, setShowBoards] = useState(false);
  // The Grid is the storyboard's default (turn 145); the choice is remembered per person, not
  // per scene, and never written to the world.
  const [storyboardLayout, setStoryboardLayoutState] = useState<"list" | "grid">(() => fold ? "list" : rememberedLayout());
  const setStoryboardLayout = (layout: "list" | "grid") => {
    setStoryboardLayoutState(layout);
    rememberLayout(layout);
  };
  // The one lightbox: the row preview, the run bar's Review and Preview's Larger all open it,
  // and its arrows walk the scene's shots carrying the selection with them.
  const [lightboxShotId, setLightboxShotId] = useState<string | null>(null);
  const [reviewingRun, setReviewingRun] = useState<{ id: string; shots: string[] } | null>(null);
  const [generateTarget, setGenerateTarget] = useState<{ shotId?: string } | null>(null);
  const [sceneReviewOpen, setSceneReviewOpen] = useState(false);
  const [boardSheetKey, setBoardSheetKey] = useState<string | null>(null);
  const [boardSheetTrigger, setBoardSheetTrigger] = useState<HTMLElement | null>(null);
  const [generatorPending, setGeneratorPending] = useState(false);
  const [generatorError, setGeneratorError] = useState<string | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  // The header's two doors (SPEC-044 R-1, R-2): the picker adds, the tiles and the place chip
  // open their dialogs. Session state, like the lightbox — a door is not an address.
  const [picker, setPicker] = useState<CastPickerMode | null>(null);
  const [openMember, setOpenMember] = useState<string | null>(null);
  const [openPlace, setOpenPlace] = useState<string | null>(null);
  // A closed picker or dialog is unmounted, and a removed modal drops focus on the body; the
  // door that opened it takes focus back, as the Generate frames dialog's does.
  const doorFocus = useRef<HTMLElement | null>(null);
  const closeDoor = () => { setPicker(null); setOpenMember(null); setOpenPlace(null); };
  // Once the modal is gone, not while it still holds the top layer: a focus() under a modal
  // dialog is ignored, and the removal then drops focus on the body.
  useEffect(() => {
    if (picker === null && openMember === null && openPlace === null) doorFocus.current?.focus();
  }, [picker, openMember, openPlace]);
  const sceneKey = `${world.meta.worldId}/${production.meta.id}/${scene.id}`;
  const scriptDrafts: ShotScriptDrafts = useMemo(() => new Map(), [sceneKey]);
  const currentSceneKey = useRef(sceneKey);
  currentSceneKey.current = sceneKey;
  const pendingGenerator = useRef<{ requestId: string; sceneKey: string } | null>(null);
  const pendingPlan = useRef<string | null>(null);
  const generateReturnFocus = useRef<HTMLElement>(null);
  // Arke can be put away (R-28). Local to the session rather than a setting: it is a gesture
  // about right now — "give me the width" — not a preference about how the app should be.
  const [localDock, setDock] = useSceneDock();
  const globalChat = useGlobalChat();
  const [renameOpen, setRenameOpen] = useState(false);
  const phone = usePhone();
  useEffect(() => { if (phone && view === "flow") { setView("storyboard"); setFull(false); } }, [phone, view]);
  const [synopsisOpen, setSynopsisOpen] = useState(false);
  // The dock title toggles between the shot and the whole scene; this remembers which shot to
  // come back to, since the scene subject carries none.
  const lastShotSubject = useRef<string | null>(null);
  const linkedShotId = searchParams.get("shot");
  const shots = orderedShots(scene);
  const linkedShot = linkedShotId !== null && shots.some((shot) => shot.id === linkedShotId) ? linkedShotId : null;
  const [subject, setSubject] = useState<WorkspaceSubject>(() =>
    linkedShot !== null
      ? { kind: "shot", shotId: linkedShot as never }
      : { kind: "scene" },
  );
  const conversationSubject: WorldChatSubject = subject.kind === "scene"
    ? { kind: "scene", sceneId: scene.id }
    : subject.kind === "shot"
      ? { kind: "shot", sceneId: scene.id, shotId: subject.shotId as never }
      : subject.kind === "board"
        ? { kind: "board", sceneId: scene.id, memberShotIds: subject.memberShotIds as never }
        : {
            kind: "edge",
            sceneId: scene.id,
            fromShotId: subject.fromShotId as never,
            toShotId: subject.toShotId as never,
          };
  const selection = useMemo(() => ({ subject, select: setSubject }), [subject]);
  useEffect(() => {
    if (linkedShot !== null) {
      setSubject({ kind: "shot", shotId: linkedShot as never });
    }
  }, [linkedShot, sceneKey]);

  const { sceneFile, staged, workingScene, write, locked, commandPending, refusalVersion } = useSceneWriter(world, production, scene);
  const workingShots = orderedShots(workingScene);
  const { stagedShotIds, newShotIds, removedShots } = stagedShotChanges(scene, workingScene);
  const artifacts: readonly ArtifactSidecar[] = world.artifacts;
  const aspect = production.meta.aspect ?? "16:9";
  // The cap the boards pack against, so Flow packs exactly as the rows do. Absent a model, the
  // widest common clip length rather than a guess that would draw boards nothing would render.
  const resolvedModel = resolveModel(
    state,
    "video",
    undefined,
    productionModel(state, production.meta.id, "video"),
  );
  // A stranded choice is still the model this production names; substituting another cap would
  // make the board move before dispatch has asked the creator to repair that choice.
  const videoModel = resolvedModel.stranded ?? resolvedModel.model;
  const capSec = videoModel?.limits.maxDurationSec ?? 10;
  const panelCap = videoModel?.limits.storyboardPanels;
  const acceptedBoardPack = useMemo(
    () => boardsForScene({ scene, production, artifacts, sheets: world.sheets, capSec, ...(panelCap !== undefined ? { panelCap } : {}) }),
    [scene, production, artifacts, world.sheets, capSec, panelCap],
  );
  const boardPack = useMemo(
    () => boardsForScene({ scene: workingScene, production, artifacts, sheets: world.sheets, capSec, ...(panelCap !== undefined ? { panelCap } : {}), stagedShotIds: newShotIds }),
    [workingScene, production, artifacts, world.sheets, capSec, panelCap, newShotIds],
  );
  // The Score reads the scene as it would stand, a proposal staged over it included, as the rows do.
  // Arke's Score for this scene, waiting on its card, is drawn where it would stand, on a dashed,
  // hatched ground, until the card is decided (turn 292c, 292f); a staged adaptation is already
  // the working scene, and reads the same way.
  const scoreProposal = pendingScoreProposal(state?.worldChat, production.meta.id, scene.id);
  // Whether a card waits is a dependency of its own: one that would clear the Score reads the same,
  // as JSON, as no card at all (codex on PR 3530).
  const scoreScene = useMemo(() => (scoreProposal === null ? workingScene : { ...workingScene, score: scoreProposal.score }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workingScene, scoreProposal === null, JSON.stringify(scoreProposal?.score)]);
  const scoreProposed = scoreProposal !== null || staged !== undefined;
  // The cues Arke's card would place or change, drawn outlined on the Sound view until it is decided (turn 294a).
  const proposedSpots = useMemo(() => {
    if (scoreProposal === null) return undefined;
    const kept = new Map((workingScene.score?.spots ?? []).map((spot) => [spot.id, JSON.stringify(spot)]));
    return new Set((scoreProposal.score?.spots ?? []).filter((spot) => kept.get(spot.id) !== JSON.stringify(spot)).map((spot) => spot.id));
  }, [scoreProposal, workingScene.score?.spots]);
  const score = useSceneScore({ scene: scoreScene, production, sheets: world.sheets, boardPack });
  // The film's cut, and whether this scene has a stretch of it: the Score's Sound view is drawn on that stretch (design turn 294).
  const cutTimeline = production.timeline?.status === "ready" ? production.timeline.timeline : null;
  const sceneOnCut = useMemo(() => cutTimeline !== null && sceneStretches(production, cutTimeline).has(scene.id), [production, cutTimeline, scene.id]);
  // The books a scene can be adapted from: the world's productions that have chapters (turn 292e).
  const books = useMemo((): ScoreBook[] => (state?.world?.productions ?? [])
    .filter((candidate) => candidate.meta.id !== production.meta.id && candidate.chapters.length > 0)
    .map((candidate) => ({ productionId: candidate.meta.id, title: candidate.meta.title, chapters: candidate.chapters.map(({ id, order, title }) => ({ id, order, title })) })),
  [state?.world?.productions, production.meta.id]);
  // Read is the screenplay, Direct one beat on its clock (turn 292b); a beat chosen in Read opens there.
  // A shot's beat chip opens its beat here, on its clock: `?view=score&beat=9`, read once as the view is.
  const askedBeat = Number.parseInt(searchParams.get("beat") ?? "", 10);
  const [scoreView, setScoreView] = useState<"read" | "direct" | "sound">(() => (searchParams.get("film") === "Direction" || Number.isInteger(askedBeat) && askedBeat > 0 ? "direct" : "read"));
  const [directBeat, setDirectBeat] = useState(() => (Number.isInteger(askedBeat) && askedBeat > 0 ? askedBeat - 1 : 0));
  const [initialBlock, setInitialBlock] = useState(() => searchParams.get("view") === "score" ? searchParams.get("block") : null);
  // A repair link can target the scene already on screen. Consume it once, including its line or beat.
  useEffect(() => {
    const requested = searchParams.get("view");
    if (requested !== "score" && requested !== "storyboard" && requested !== "preview") return;
    setView(requested === "score" && productionShape(production.meta).playsAsBeats ? "storyboard" : requested);
    const direct = Number.isInteger(askedBeat) && askedBeat > 0;
    setScoreView(direct ? "direct" : "read");
    if (direct) setDirectBeat(askedBeat - 1);
    setInitialBlock(requested === "score" ? searchParams.get("block") : null);
    const params = new URLSearchParams(searchParams);
    params.delete("view");
    params.delete("beat");
    params.delete("block");
    setSearchParams(params, { replace: true });
  }, [searchParams, askedBeat, production.meta, setSearchParams]);
  const stagedBoards =
    JSON.stringify(scene.boards) !== JSON.stringify(workingScene.boards) ||
    JSON.stringify(acceptedBoardPack) !== JSON.stringify(boardPack);
  const episodeIds = new Set(production.episodes.filter((episode) => episode.scenes.includes(scene.id)).map((episode) => episode.id));
  const lengthFindings = seasonFindings(production).filter((finding) => finding.kind === "cost-pattern" && episodeIds.has(finding.about));
  const totalSec = shots.reduce((sum, shot) => sum + (shot.durationSec ?? DEFAULT_SHOT_SEC), 0);
  // A visual novel reads its shots as beats (turn 174): the rows carry their lines and whether
  // each is voiced, the table read voices the rest, and a beat that keeps the picture before it
  // counts as having one. The plan is asked only here, where there are lines to plan.
  // Lines nothing can voice still ask it: the plan's reasons are how Voice lines says what to
  // repair, even when no line in the scene can be voiced yet (codex round 5).
  const { playsAsBeats, kind, isEpisodic } = productionShape(production.meta);
  const canPrint = !production.spine && (kind === "film" || isEpisodic);
  // Builder Chat already owns the conversation. Leave the scene its full width.
  const dock = localDock && !(canPrint && globalChat);
  const filmTab = canPrint && filmTabs.find(tab => tab === searchParams.get("film"));
  const reviewTab = filmTab === "Takes" || filmTab === "Animatic" || filmTab === "Performances" ? filmTab : null;
  const openFilmTab = (tab?: FilmTab) => {
    setSearchParams(params => {
      if (tab) params.set("film", tab);
      else params.delete("film");
      return params;
    }, { replace: true });
    if (tab === "Screenplay" || tab === "Direction") {
      chooseView("score");
      setScoreView(tab === "Direction" ? "direct" : "read");
      setSheetOpen(false);
    } else if (tab === "Storyboard") chooseView("storyboard");
    else if (tab === "Blocking") chooseView("plan");
  };
  const [sheetOpen, setSheetOpen] = useState<false | "open" | "editing">(false);
  const heldEditor = useRef<HTMLElement | null>(null);
  const showingSheet = !reviewTab && canPrint && sheetOpen && view === "score" && score.beats.length > 0;
  const holdingEdit = showingSheet && sheetOpen === "editing";
  useEffect(() => {
    setSheetOpen(false);
    heldEditor.current = null;
  }, [view, scene.id, production.meta.id, world.meta.worldId]);
  // A production that becomes a visual novel while Flow is open has no Flow to show: the page
  // moves to its beats rather than staying on a view with no tab (codex round 14).
  useEffect(() => {
    if (playsAsBeats && (view === "flow" || view === "score")) setView("storyboard");
  }, [playsAsBeats, view]);
  const beatLines = useMemo(
    () => (playsAsBeats ? deriveRehearsalLines(scene, world.sheets, { narration: true }) : []),
    [playsAsBeats, scene, world.sheets],
  );
  const tableRead = useTableReadPlan({ worldId: world.meta.worldId, production, scene, lines: beatLines });
  const beatsView = useMemo((): BeatsView | undefined => {
    if (!playsAsBeats) return undefined;
    const byShot = new Map<string, SceneBeat[]>();
    for (const beat of sceneBeats(workingScene)) byShot.set(beat.shot.id, [...(byShot.get(beat.shot.id) ?? []), beat]);
    // The plan is the accepted scene's. A staged proposal that rewrites a line keeps its id, and
    // its words were never read: they show unvoiced, never as the old words' audio (codex round 13).
    const accepted = new Map(sceneBeats(scene).flatMap((beat) => (beat.lineId === undefined ? [] : [[beat.lineId, beat.text] as const])));
    const proposed = new Map(sceneBeats(workingScene).flatMap((beat) => (beat.lineId === undefined ? [] : [[beat.lineId, beat.text] as const])));
    const voices = new Map([...lineVoices(tableRead.plan)].filter(([lineId]) => proposed.get(lineId) === accepted.get(lineId)));
    return { byShot, voices, pictureShotId: (shotId) => beatPictureShotId(workingShots, shotId) };
  }, [playsAsBeats, scene, workingScene, workingShots, tableRead.plan]);
  const framed = shots.filter((shot) => shotHasFrame(production, artifacts, playsAsBeats ? beatPictureShotId(shots, shot.id) : shot.id)).length;
  const focus = selectedShotId(subject);
  const focused = focus === null ? undefined : workingShots.find((shot) => shot.id === focus);
  if (focus !== null) lastShotSubject.current = focus;
  const shotLabel = (shotId: string) => {
    const shot = workingShots.find((candidate) => candidate.id === shotId);
    return shot === undefined ? shotId : `shot ${shot.number}`;
  };
  // Words for Arke, put in the composer for the person to send; the dock opens to show them.
  const askArke = (text: string) => {
    setFull(false);
    const surface = globalChat?.forPage();
    if (globalChat && surface) {
      globalChat.setValue(surface.key, "draft", text);
      globalChat.open(surface);
      return;
    }
    setDock(true);
  };
  const talkToArke = () => {
    // The dock sits beneath full screen; a pinned dock nobody can see is nothing.
    setFull(false);
    // With Builder Chat the scene's conversation is mounted there, not in the dock, so opening
    // the dock after the chat was closed showed an empty column (issue 3085). The rail already
    // opens the chat; this does the same.
    if (globalChat) globalChat.open();
    else setDock(true);
    requestAnimationFrame(() => {
      (document.querySelector(globalChat ? ".fy-global-chat-conversation .fy-cx__editor" : ".fy-arke .fy-cx__editor") as HTMLElement | null)?.focus();
    });
  };
  const sceneRuns = [...(state?.frameRuns ?? [])]
    .filter((candidate) =>
      candidate.worldId === world.meta.worldId &&
      candidate.productionId === production.meta.id &&
      candidate.run.sceneId === scene.id)
    .sort((left, right) => right.run.createdAt.localeCompare(left.run.createdAt));
  const visibleSceneRuns = sceneRuns.filter((candidate) => candidate.run.dismissed !== true);
  // Cancel returns the row to idle at once, so a cancelled run never becomes the bar. The
  // coordinator keeps the record until it is dismissed, and that dismiss is sent below — once
  // per run, and only once it was actually delivered.
  const frameRun = visibleSceneRuns.find((candidate) => candidate.status === "active" || candidate.status === "paused")
    ?? visibleSceneRuns.find((candidate) => candidate.status === "completed")
    ?? null;
  const producedShotIds = frameRun === null ? [] : producedShots(frameRun, artifacts);
  const reviewShotId = producedShotIds[0] ?? null;
  const retryRun = reviewingRun ? sceneRuns.find(candidate => candidate.run.id === reviewingRun.id) ?? null : frameRun;
  const dismissedCancelled = useRef(new Set<string>());
  useEffect(() => {
    for (const candidate of visibleSceneRuns) {
      if (candidate.status !== "cancelled" || dismissedCancelled.current.has(candidate.run.id)) continue;
      const sent = frameRunCommand({
        kind: "frame-run-dismiss",
        worldId: world.meta.worldId,
        productionId: production.meta.id,
        runId: candidate.run.id,
      });
      if (sent) dismissedCancelled.current.add(candidate.run.id);
    }
  });
  const boardsVisible = showBoards || frameRun?.run.mode === "board";
  const selectedBoard = boardSheetKey === null || !boardPack.ok
    ? null
    : boardPack.boards.find((board) => JSON.stringify(board.memberShotIds) === boardSheetKey) ?? null;
  const subjectBoard = subject.kind !== "board" || !boardPack.ok
    ? null
    : boardPack.boards.find((board) => subjectMatchesBoard(subject, board.memberShotIds)) ?? null;
  const episode = production.episodes.find((candidate) => candidate.scenes.includes(scene.id));
  const locationSheet = scene.inherits?.location === undefined
    ? undefined
    : world.sheets.find((sheet) => sheet.id === scene.inherits?.location);
  // A place the world has no sheet for still reads as words, never as its slug.
  const locationName = scene.inherits?.location === undefined ? null : locationSheet?.name ?? dramaSpeakerLabel(scene.inherits.location);
  // The Plan is the place's (design turn 285): a scene with no place has none, and a visual novel
  // has no cameras to stand in one. A place taken away while the Plan is open leaves no tab to
  // stand on, so the page goes back to the storyboard.
  const hasPlan = locationSheet?.type === "location" && !playsAsBeats;
  useEffect(() => {
    if (!hasPlan && view === "plan") setView("storyboard");
  }, [hasPlan, view]);
  const dockTitle =
    subject.kind === "edge"
      ? `Arke · Edge ${subject.fromShotId ?? "Entry"} to ${subject.toShotId ?? "Exit"}`
      : subject.kind === "board"
        ? `Arke · ${subjectBoard === null ? "Board" : `Board ${subjectBoard.letter}`}`
        : focused === undefined
          ? `Arke · Scene ${scene.number}`
          : `Arke · Shot ${focused.number}`;
  const dockSubject = subject.kind === "edge"
    ? "scene flow"
    : subject.kind === "board"
      ? subjectBoard === null
        ? `${subject.memberShotIds.length} shots`
        : `shots ${workingShots.find((shot) => shot.id === subjectBoard.memberShotIds[0])?.number ?? "?"}–${workingShots.find((shot) => shot.id === subjectBoard.memberShotIds.at(-1))?.number ?? "?"} · ${subjectBoard.durationSec}s`
      : focused === undefined
        ? `${scene.title} · v${scene.version}`
        : `${focused.title} · ${shotHasFrame(production, artifacts, focused.id) ? "frame filed" : "no frame"}`;
  const focusedFrame = focused && shotFramePath(production, artifacts, focused.id, newShotIds.has(focused.id));
  const thumbnailSrc = world.meta.slug && focusedFrame?.path ? mediaUrl(world.meta.slug, focusedFrame.path) : null;
  const selectedShot = !playsAsBeats && subject.kind === "shot" && (view === "score" || view === "storyboard") ? focused : undefined;
  const prepareFrames = (trigger: HTMLElement, shotId?: string) => {
    generateReturnFocus.current = trigger;
    setGenerateTarget(shotId === undefined ? {} : { shotId });
  };

  useEffect(
    () =>
      subscribePlanResults((event) => {
        if (
          event.worldId !== world.meta.worldId ||
          event.productionId !== production.meta.id ||
          event.requestId !== pendingPlan.current
        ) {
          return;
        }
        pendingPlan.current = null;
        setPlanError(event.disposition === "failed" ? (event.reason ?? "The plan could not be created.") : null);
      }),
    [world.meta.worldId, production.meta.id],
  );
  useEffect(
    () =>
      subscribeBenchSubjectOpened((event) => {
        const pending = pendingGenerator.current;
        if (
          pending === null ||
          pending.sceneKey !== currentSceneKey.current ||
          event.worldId !== world.meta.worldId ||
          event.requestId !== pending.requestId
        ) {
          return;
        }
        pendingGenerator.current = null;
        setGeneratorPending(false);
        if (event.sessionId === null) {
          setGeneratorError(event.reason ?? "The generator session could not be prepared.");
          return;
        }
        setGeneratorError(null);
        void navigate(`/w/${world.meta.worldId}/artifacts/bench/${event.sessionId}`);
      }),
    [navigate, world.meta.worldId],
  );
  useEffect(() => {
    if (connection === "open" || pendingGenerator.current === null) return;
    pendingGenerator.current = null;
    setGeneratorPending(false);
    setGeneratorError("Connection lost - try again.");
  }, [connection]);
  useEffect(() => {
    if (connection === "open" || pendingPlan.current === null) return;
    pendingPlan.current = null;
    setPlanError("Connection lost - try again.");
  }, [connection]);
  const openGenerator = (
    subject: Extract<ClientMessage, { kind: "bench-open-subject" }>["subject"],
    mode?: "image" | "video",
  ) => {
    if (pendingGenerator.current !== null) return;
    const requestId = sendBenchOpenSubject({
      worldId: world.meta.worldId,
      productionId: production.meta.id,
      sceneId: scene.id,
      subject,
      ...(mode === undefined ? {} : { mode }),
    });
    if (requestId !== null) {
      pendingGenerator.current = { requestId, sceneKey };
      setGeneratorPending(true);
      setGeneratorError(null);
    } else {
      setGeneratorError("Not connected - try again.");
    }
  };
  // The Stage is the shot page's second view (turn 145): a Flow staging node, and a blockout or
  // playblast Arke was asked for in the production's chat, all open that shot's page on it.
  const shotPage = (shotId: string, stage = false) =>
    `/w/${world.meta.worldId}/p/${production.meta.id}/scenes/${scene.id}/shots/${shotId}${stage ? "?view=stage" : ""}`;
  const openStage = (shotId: string) => { void navigate(shotPage(shotId, true)); };
  const constructionRequest = state?.stageConstructionRequests?.find(request => request.worldId === world.meta.worldId && request.productionId === production.meta.id && request.sceneId === scene.id);
  const playblastRequest = state?.stagePlayblastRequests?.find((request) =>
    request.worldId === world.meta.worldId && request.productionId === production.meta.id && request.sceneId === scene.id);
  const requestedShot = constructionRequest?.shotId ?? playblastRequest?.shotId;
  const requestedAction = constructionRequest?.actionId ?? playblastRequest?.actionId;
  useEffect(() => {
    if (requestedShot !== undefined && orderedShots(workingScene).some((shot) => shot.id === requestedShot)) openStage(requestedShot);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedAction, requestedShot]);
  const planVideo = () => {
    if (pendingPlan.current !== null || sceneFile === undefined || videoModel == null) return;
    // The scene page chooses nothing per dispatch (SPEC-044 R-26): the coordinator resolves the
    // scene's cast into references when it plans, and the Bench keeps the one per-dispatch off.
    pendingPlan.current = dispatchScenePlanned(
      world.meta.worldId,
      production.meta.id,
      sceneFile,
      "whole-scene",
      videoModel.id,
      "review-gated",
    );
    setPlanError(null);
  };
  useEffect(() => {
    // The scene route reuses this component. A response belongs to the scene that sent it and must
    // not navigate back from a newer scene or leave that newer scene's actions blocked.
    pendingGenerator.current = null;
    pendingPlan.current = null;
    setGeneratorPending(false);
    setGeneratorError(null);
    setPlanError(null);
  }, [world.meta.worldId, production.meta.id, scene.id]);
  useEffect(() => {
    frameRunCommand({ kind: "frame-run-list", worldId: world.meta.worldId, productionId: production.meta.id });
  }, [world.meta.worldId, production.meta.id]);

  const scoreSwitch = view === "score" && score.beats.length > 0 && (
    <div className="fy-sw__layouts" role="group" aria-label="Score view">
      {(cutTimeline !== null && sceneOnCut ? ["read", "direct", "sound"] as const : ["read", "direct"] as const).map(candidate => (
        <button key={candidate} type="button" aria-pressed={!showingSheet && scoreView === candidate}
          disabled={holdingEdit && candidate !== scoreView}
          onClick={() => {
            const editor = heldEditor.current;
            heldEditor.current = null;
            setSheetOpen(false);
            setScoreView(candidate);
            if (editor) requestAnimationFrame(() => editor.focus());
          }}>
          {candidate === "read" ? "Read" : candidate === "direct" ? "Direct" : "Sound"}
        </button>
      ))}
      {canPrint && <button type="button" aria-pressed={showingSheet}
        onMouseDown={event => event.preventDefault()}
        onClick={event => {
          if (showingSheet) return;
          // Move focus before hiding the editor. A visit to Sheet must not
          // trigger Direct's save on blur or Sound's save on unmount.
          const active = document.activeElement;
          heldEditor.current = active instanceof HTMLElement && active.closest(".fy-score") &&
            active.matches("input,textarea,[contenteditable=true]") ? active : null;
          event.currentTarget.focus();
          setSheetOpen(heldEditor.current ? "editing" : "open");
        }}>Sheet</button>}
    </div>
  );
  return (
    <SelectionProvider value={selection}>
      <div className="fy-sw" data-screen="scene-detail" data-testid="scene-workspace" data-dock={dock ? "true" : "false"} data-full={fullscreen ? "true" : undefined}>
        <main className="fy-sw__centre" data-sheet={showingSheet || undefined}
          onBlurCapture={event => { if (heldEditor.current === event.target) event.stopPropagation(); }}>
          {phone && <SceneBackRow context={`${production.meta.title} · Scenes`} title={`Scene ${scene.number} · ${scene.title}`} onBack={() => navigate(`/w/${world.meta.worldId}/p/${production.meta.id}/scenes`)}>
            <button type="button" onClick={() => setSynopsisOpen(true)}>Scene details</button>
            <button type="button" onClick={() => setShowBoards(!showBoards)}>{showBoards ? "Hide boards" : "Show boards"}</button>
            <button type="button" onClick={talkToArke}>Ask Arke</button>
            <button type="button" disabled={locked} onClick={() => setRenameOpen(true)}>Rename</button>
          </SceneBackRow>}
          {renameOpen && <SceneRenameSheet title="Rename scene" value={scene.title} locked={locked} onClose={() => setRenameOpen(false)} onCommit={title => write({ kind: "edit-scene", title })} />}
          <ScreenSourceNotice world={world} production={production} target={{ sceneId: scene.id }} record={scene} />
          <PageSheet open={synopsisOpen} onClose={() => setSynopsisOpen(false)} title="Scene details" keepMounted>
            <Suspense fallback={null}><ToolProgress inEditor /></Suspense>
            <SceneSynopsis scene={scene} onCommit={(synopsis) => write({ kind: "edit-scene", synopsis })} />
            <SceneCamera scene={scene} disabled={locked} onCommit={(defaults) => write({ kind: "edit-scene", defaults })} />
          </PageSheet>
          {fullscreen ? (
            <>
              <div className="fy-sw__fullpill">
                {production.meta.title} · {episode === undefined ? "" : `episode ${episode.order} · `}scene {scene.number}
                <i aria-hidden="true" />
                <b>Flow</b>
              </div>
              <button type="button" className="fy-sw__fullexit" title="Leave full screen" aria-label="Leave full screen" onClick={() => setFull(false)}>
                <Minimize2 size={14} />
              </button>
            </>
          ) : null}
          <header className="fy-sw__head">
            {/* Levels part on slashes (turn 139); a dot is a name's own, as in "Scene 4 · Night". */}
            <p className="fy-sw__breadcrumb">
              {production.meta.title}
              {episode === undefined ? ` \u00a0/\u00a0 Scene ${scene.number}` : ` \u00a0/\u00a0 Episode ${episode.order} \u00a0/\u00a0 ${episode.title}`}
            </p>
            <div className="fy-sw__headline">
              <h1 className="fy-sw__title">
                Scene {scene.number} ·{" "}
                <SceneTitle
                  title={scene.title}
                  locked={staged !== undefined || sceneFile === undefined || commandPending}
                  onCommit={(title) => write({ kind: "edit-scene", title })}
                />
              </h1>
              <div className="fy-sw__actions">
                {canPrint && <Button size="sm" variant="outline" disabled={holdingEdit}
                  onClick={() => openFilmTab(filmTab ? undefined : "Screenplay")}>{filmTab ? "Exit film view" : "Film workflow"}</Button>}
                {/* Set a scene up here, then edit it in the Cut (design turn 293f): the Cut opens on this scene. */}
                {!playsAsBeats && production.spine === null && (
                  <Button variant="outline" size="sm" className="fy-sw__opencut" onClick={() => navigate(`/w/${world.meta.worldId}/p/${production.meta.id}/cut?scene=${scene.id}`)}>
                    <Film size={12} />Open in Cut
                  </Button>
                )}
                {reviewTab ? null : selectedShot ? <section className="fy-sw__current" aria-label="Selected shot">
                  {thumbnailSrc && <img src={thumbnailSrc} alt="" />}
                  <div><strong>Shot {selectedShot.number} · {selectedShot.title}</strong><span>{focusedFrame?.hasFrame ? "Frame filed" : "Frame missing"}</span></div>
                  {focusedFrame?.hasFrame
                    ? <Button variant="primary" size="sm" onClick={() => setLightboxShotId(selectedShot.id)}>Review frame</Button>
                    : <Button variant="primary" size="sm" disabled={stagedShotIds.has(selectedShot.id)} onClick={(event) => prepareFrames(event.currentTarget, selectedShot.id)}>Prepare frame</Button>}
                </section> : <Button variant="primary" size="sm" onClick={(event) => prepareFrames(event.currentTarget)}>{playsAsBeats ? "Generate pictures" : "Generate frames"}</Button>}
              </div>
            </div>
            <div className="fy-sw__context" aria-label="Scene context">
              <div className="fy-sw__cast" aria-label="Cast">
                <span className="fy-sw__context-label">Cast</span>
                {sceneCast(scene, world.sheets).map((sheetId) => {
                  const sheet = world.sheets.find((candidate) => candidate.id === sheetId);
                  const name = sheet?.name ?? sheetId;
                  return (
                    <button
                      type="button"
                      key={sheetId}
                      className="fy-sw__tile"
                      title={name}
                      aria-label={name}
                      aria-haspopup="dialog"
                      aria-expanded={openMember === sheetId}
                      onClick={(event) => { doorFocus.current = event.currentTarget; setOpenMember(sheetId); }}
                    >
                      {sheet === undefined ? <span aria-hidden="true">{initials(name).slice(0, 1)}</span> : <SheetPicture world={world} sheet={sheet} />}
                    </button>
                  );
                })}
                <button type="button" className="fy-sw__tile fy-sw__tile--add" title="Add a character" aria-label="Add a character" aria-haspopup="dialog" disabled={locked} onClick={(event) => { doorFocus.current = event.currentTarget; setPicker("character"); }}>
                  <Plus size={16} />
                </button>
              </div>
              <div className="fy-sw__location">
                {locationName === null ? (
                  <button type="button" className="fy-sw__door" aria-haspopup="dialog" disabled={locked} onClick={(event) => { doorFocus.current = event.currentTarget; setPicker("location"); }}>
                    <Plus size={15} />Add a location
                  </button>
                ) : (
                  <button type="button" className="fy-sw__place" title={locationName} aria-haspopup="dialog" aria-expanded={openPlace !== null} onClick={(event) => { doorFocus.current = event.currentTarget; setOpenPlace(scene.inherits?.location ?? null); }}>
                    <span className="fy-sw__plate" aria-hidden="true">{locationSheet === undefined ? initials(locationName).slice(0, 1) : <SheetPicture world={world} sheet={locationSheet} />}</span>
                    <span className="fy-sw__place-name"><span className="fy-sw__context-label">Location</span><span>{locationName}</span></span>
                  </button>
                )}
              </div>
              <div className="fy-sw__metrics" aria-label="Scene metrics"><span><ImageMark size={16} />{aspect}</span><span><Film size={16} />{shots.length} shot{shots.length === 1 ? "" : "s"}</span><span data-testid="scene-length"><Timer size={16} />{sceneSongLine(production, scene) ?? seconds(totalSec)}</span></div>
              <details className="fy-sw__details" onKeyDown={(event) => {
                if (event.key !== "Escape" || event.defaultPrevented) return;
                event.currentTarget.open = false;
                event.currentTarget.querySelector("summary")?.focus();
              }}>
                <summary aria-label="Scene details" title="Scene details"><More size={18} /></summary>
                <div className="fy-sw__detailspanel">
                  <Suspense fallback={null}><ToolProgress inEditor /></Suspense>
                  <SceneSynopsis scene={scene} onCommit={(synopsis) => write({ kind: "edit-scene", synopsis })} />
                  <SceneCamera scene={scene} disabled={locked} onCommit={(defaults) => write({ kind: "edit-scene", defaults })} />
                  {scene.inherits?.timeOfDay === undefined ? null : <span>{scene.inherits.timeOfDay}</span>}
                  {scene.inherits?.tone === undefined ? null : <span>{scene.inherits.tone}</span>}
                </div>
              </details>
            </div>
            {lengthFindings.map((finding) => <p key={finding.about} className="fy-mono" data-testid="episode-length-note">{finding.message}</p>)}
            {sceneReviewOpen ? <SceneReview scene={scene} onClose={() => setSceneReviewOpen(false)} /> : null}
            {generatorError === null ? null : <p role="alert" className="fy-swboards__refusal">{generatorError}</p>}
          </header>

          {/*
            Tabs are a mode of working, not a rendering of the same thing — so they are a
            radiogroup rather than links: choosing one is a choice about this scene, and it
            must not take the address bar with it or the browser Back button becomes an undo
            for something nobody did.
          */}
          <div className="fy-sw__toolbar">
            <div className="fy-sw__tabs" data-film={filmTab || undefined} role="radiogroup" aria-label="View" onKeyDown={(event) => {
              if (event.altKey || event.ctrlKey || event.metaKey) return;
              const backward = event.key === "ArrowLeft" || event.key === "ArrowUp";
              if (!backward && event.key !== "ArrowRight" && event.key !== "ArrowDown") return;
              const radios = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
              const index = radios.findIndex((radio) => radio === event.target);
              if (index < 0) return;
              event.preventDefault();
              const next = radios[(index + (backward ? -1 : 1) + radios.length) % radios.length]!;
              next.focus();
              next.click();
            }}>
              {filmTab ? filmTabs.filter(tab => tab !== "Blocking" || hasPlan).map(tab =>
                <button key={tab} role="radio" type="button" aria-checked={filmTab === tab} disabled={holdingEdit && tab !== filmTab}
                  tabIndex={filmTab === tab ? 0 : -1} className="fy-sw__tab" data-on={filmTab === tab ? "true" : undefined}
                  onClick={() => openFilmTab(tab)}>{tab}</button>
              ) : <>
              {/* The Score is a film's first tab (turn 292); a visual novel reads as its beats. */}
              {(["score", "storyboard", "flow", "plan", "preview"] as const).filter((candidate) => (candidate !== "score" || !playsAsBeats) && (candidate !== "flow" || !(playsAsBeats || phone)) && (candidate !== "plan" || hasPlan)).map((candidate) => (
                <button
                  key={candidate}
                  type="button"
                  role="radio"
                  aria-checked={view === candidate}
                  disabled={holdingEdit && candidate !== view}
                  tabIndex={view === candidate ? 0 : -1}
                  className="fy-sw__tab"
                  data-on={view === candidate ? "true" : undefined}
                  onClick={() => chooseView(candidate)}
                >
                  {candidate === "score" ? "Score" : candidate === "storyboard" ? (playsAsBeats ? "Beats" : "Storyboard") : candidate === "flow" ? "Flow" : candidate === "plan" ? "Plan" : "Preview"}
                </button>
              ))}</>}
            </div>
            <span className="fy-sw__spacer" />
            {view === "plan" && scene.inherits?.location && (world.placePlans.some(plan => plan.sheetId === scene.inherits?.location) || scene.blocking?.sets?.length) ?
              <PlanExportButton world={world} sheetId={scene.inherits.location} from={{ production, scene }} /> : null}
            {/*
              A run owns the row (R-4, R-17): the bar stands where the coverage line was, and
              the boards toggle waits until the run has finished.
            */}
            {frameRun !== null ? (
              <FrameRunBar
                run={frameRun}
                worldId={world.meta.worldId}
                productionId={production.meta.id}
                // Review opens the first frame THIS run put down, in the lightbox, to arrow through
                // (R-19): a frame is the run's when one of its own jobs produced the artifact, so a
                // shot whose retry failed over an older frame is never shown as new output, and a
                // run that put down nothing has nothing to review.
                {...(reviewShotId === null || frameRun === null ? {} : { onReview: () => { setReviewingRun({ id: frameRun.run.id, shots: producedShotIds }); setLightboxShotId(reviewShotId); } })}
              />
            ) : shots.length === 0 ? null : (
              <span className="fy-sw__coverage" data-ready={framed > 0 || undefined}>
                <span aria-hidden="true" />{framed} of {shots.length} {playsAsBeats ? "pictures" : "frames"} ready
              </span>
            )}
            {/* Voicing prepares the accepted lines, so it waits while a proposal is staged over them. */}
            {playsAsBeats && staged === undefined ? (
              <VoiceLinesControl
                plan={tableRead.plan}
                preparing={tableRead.preparing}
                notice={tableRead.notice}
                onPrepare={tableRead.prepare}
                estimate={tableRead.plan?.items.some((item) => state?.app.manifest?.models.some((model) => model.id === item.model && model.pricing.kind === "perToken")) ?? false}
                planNote={tableReadPlanNote(tableRead.plan, state?.app.manifest?.models ?? [])}
              />
            ) : null}
            <details className="fy-sw__options">
              <summary>Scene tools</summary>
              <div className="fy-sw__options-body">
                <Button variant="outline" size="sm" onClick={() => setSceneReviewOpen((open) => !open)}>Review scene</Button>
                {(selectedShot || reviewTab) && <Button variant="outline" size="sm" onClick={(event) => prepareFrames(event.currentTarget)}>Generate frames</Button>}
                {view === "score" && <span className="fy-score__meta" data-testid="score-data-line">{scoreDataLine(workingScene, score)}</span>}
                <ProductionSpend production={production} sceneId={scene.id} />
                {/* Boards pack shots into a clip's length; a visual novel renders no clips. */}
                {!playsAsBeats && view !== "score" && (frameRun === null || frameRun.status === "completed") ? (
                  <button
                    type="button"
                    className="fy-sw__boards-toggle"
                    aria-pressed={showBoards}
                    title="Group shots into boards that fit the clip limit"
                    onClick={() => setShowBoards((shown) => !shown)}
                  >
                    {showBoards ? "Boards on" : "Show boards"}
                  </button>
                ) : null}
                {!canPrint && scoreSwitch}
                {view === "storyboard" ? (
                  <div className="fy-sw__layouts" role="group" aria-label="Storyboard layout">
                    {(["grid", "list"] as const).map((layout) => (
                      <button
                        key={layout}
                        type="button"
                        aria-pressed={(boardsVisible ? "list" : storyboardLayout) === layout}
                        disabled={layout === "grid" && frameRun?.run.mode === "board"}
                        // Moving focus would blur and commit the current editor before the layout changes.
                        onPointerDown={(event) => event.preventDefault()}
                        onClick={() => { setStoryboardLayout(layout); if (layout === "grid") setShowBoards(false); }}
                      >
                        {layout === "list" ? <ListBullet size={14} /> : <Grid2x2 size={14} />}{layout === "list" ? "List" : "Grid"}
                      </button>
                    ))}
                  </div>
                ) : null}
                {view === "flow" ? (
                  <button type="button" className="fy-sw__full" title="Full screen" aria-label="Full screen" onClick={() => setFull(true)}>
                    <Maximize2 size={14} />
                  </button>
                ) : null}
              </div>
            </details>
          </div>
          {canPrint && (!filmTab || filmTab === "Direction") && scoreSwitch}
          {holdingEdit && <p role="status">
            Sheet shows saved wording. Return to {scoreView === "direct" ? "Direct" : scoreView === "sound" ? "Sound" : "Read"} to finish your edit.
          </p>}
          {showingSheet && <Suspense fallback={<p>Preparing the direction sheet…</p>}>
            <DirectionSheet world={world} production={production} scene={scoreScene} score={score}
              proposed={scoreProposed} selected={focused?.id} />
          </Suspense>}
          {frameRun === null ? null : (
            <FrameRunBoardFailures
              run={frameRun}
              jobs={state?.app.jobs ?? []}
              worldId={world.meta.worldId}
              productionId={production.meta.id}
            />
          )}

          {reviewTab ? <Suspense fallback={<p>Opening {reviewTab}…</p>}>
            <FilmReview key={scene.id + reviewTab} world={world} production={production} scene={scene}
              tab={reviewTab} onTab={openFilmTab} disabled={connection !== "open" || commandPending || staged !== undefined} />
          </Suspense> : view === "score" && score.beats.length > 0 && scoreView === "sound" && cutTimeline !== null && sceneOnCut ? (
            <Suspense fallback={null}>
              <SceneScoreSound world={world} production={production} scene={scoreScene} score={score} artifacts={artifacts} timeline={cutTimeline} suspended={showingSheet}
                locked={scoreProposed || sceneFile === undefined || commandPending} proposed={proposedSpots} refusalVersion={refusalVersion}
                onScore={(patch) => write({ kind: "set-score", score: patch })}
                onAskArke={askArke} />
            </Suspense>
          ) : view === "score" && score.beats.length > 0 && scoreView === "direct" ? (
            <Suspense fallback={<p>Opening Direct…</p>}><SceneScoreDirect
              world={world}
              production={production}
              scene={scoreScene}
              score={score}
              artifacts={artifacts}
              newShotIds={newShotIds}
              beatIndex={directBeat}
              onBeat={setDirectBeat}
              refusalVersion={refusalVersion}
              locked={scoreProposed || sceneFile === undefined || commandPending}
              proposed={scoreProposed}
              onScore={(patch) => write({ kind: "set-score", score: patch })}
              onScoreBeat={(beat) => askArke(`Score beat ${beat.number}, "${beat.name}", from its intent${beat.intent === undefined ? "" : `: "${beat.intent}"`}. Write its turn, feel, tempo and tell; each line's playing, body and eyes, every look with its moment and a glance given once on its word; the listener; and the nots that would make it obvious. Propose it as one set-score card; don't make anything.`)}
            /></Suspense>
          ) : view === "score" && (score.beats.length > 0 || shots.length === 0) ? (
            <SceneScoreRead
              key={initialBlock ?? "screenplay"} initialBlock={initialBlock}
              start={score.beats.length ? undefined : {
                books,
                locked: staged !== undefined || sceneFile === undefined || commandPending,
                onAdapt: (book, chapter) => askArke(`Adapt scene ${scene.number}, "${scene.title}", from chapter ${chapter.order}, "${chapter.title}", of ${book.title}: read get_script_against_chapter and the chapter, and write the script with screen-dialogue, every line the book quotes word for word and the talk it reports spoken, marked as added. Put its Score on the same card, as replace-script with score: the beats from the chapter's, each line's playing, body and eyes, the locks and the sound. Then propose its shots on their set-ups. Don't make anything.`),
                onTalkToArke: talkToArke,
                onAddFirstShot: () => write({ kind: "insert-shot", at: { atStart: true }, shot: { title: UNTITLED_SHOT, description: "" } }),
              }}
              world={world}
              production={production}
              write={locked || scoreProposed ? undefined : write}
              refusalVersion={refusalVersion}
              proposed={scoreProposed}
              scene={scoreScene}
              score={score}
              artifacts={artifacts}
              newShotIds={newShotIds}
              onOpenShot={(shotId) => navigate(shotPage(shotId))}
              onOpenBeat={(index) => { setDirectBeat(index); setScoreView("direct"); }}
            />
          ) : view === "storyboard" || view === "score" ? (
            // An empty Score is the storyboard's empty page, Build this scene (turn 292e).
            <StoryboardRows
              scriptDrafts={scriptDrafts}
              layout={boardsVisible ? "list" : storyboardLayout}
              scene={workingScene}
              acceptedScene={scene}
              world={world}
              production={production}
              artifacts={artifacts}
              sheets={world.sheets}
              slug={world.meta.slug}
              digests={digests}
              aspect={aspect}
              capSec={capSec}
              boardPack={boardPack}
              showBoards={boardsVisible}
              stagedShotIds={stagedShotIds}
              newShotIds={newShotIds}
              stagedBoards={stagedBoards}
              locked={staged !== undefined || sceneFile === undefined || commandPending}
              generatorPending={generatorPending}
              onCommand={write}
              refusalVersion={refusalVersion}
              frameRun={frameRun}
              jobs={state?.app.jobs ?? []}
              worldId={world.meta.worldId}
              onViewBoardSheet={(board: PackedBoard, trigger) => {
                setBoardSheetTrigger(trigger);
                setBoardSheetKey(JSON.stringify(board.memberShotIds));
              }}
              onGenerateFrame={(shotId, trigger) => prepareFrames(trigger, shotId)}
              onEditShot={(shotId) => navigate(shotPage(shotId))}
              onOpenShotInGenerator={(shotId) => openGenerator({ kind: "shot", shotId })}
              onPreviewShot={setLightboxShotId}
              onTalkToArke={talkToArke}
              onPlanVideo={planVideo}
              onRenderBoard={(memberShotIds) => openGenerator({ kind: "board", memberShotIds })}
              {...(beatsView === undefined ? {} : { beats: beatsView })}
            />
          ) : view === "flow" ? (
            <SceneFlow
              fullscreen={fullscreen}
              scene={workingScene}
              production={production}
              sheets={world.sheets}
              placePlan={scenePlacePlan(world.placePlans, workingScene)}
              artifacts={artifacts}
              slug={world.meta.slug}
              boardPack={boardPack}
              capSec={capSec}
              stagedShotIds={stagedShotIds}
              newShotIds={newShotIds}
              stagedBoards={stagedBoards}
              locked={staged !== undefined || sceneFile === undefined || commandPending}
              onCommand={write}
              generatorPending={generatorPending}
              onOpenShotInGenerator={(shotId) => openGenerator({ kind: "shot", shotId })}
              onOpenCharacter={(sheetId, trigger) => { doorFocus.current = trigger; setOpenMember(sheetId); }}
              onOpenStage={openStage}
              onEditShot={(shotId) => navigate(shotPage(shotId))}
              onViewBoardSheet={(memberShotIds, trigger) => {
                setBoardSheetTrigger(trigger);
                setBoardSheetKey(JSON.stringify(memberShotIds));
              }}
              onShowBoards={() => {
                setFull(false);
                setShowBoards(true);
                chooseView("storyboard");
              }}
              onRenderBoard={(memberShotIds) => openGenerator({ kind: "board", memberShotIds })}
              onTalkToArke={talkToArke}
            />
          ) : view === "plan" ? (
            // The accepted scene, not a staged proposal over it: a position is the place's and is
            // written at once, so its shots are counted as the place's other scenes see them.
            <LazyScenePlan world={world} production={production} scene={scene} onOpenStage={openStage} />
          ) : playsAsBeats ? (
            // A visual novel previews as it will be read (174d): the beat player over the window,
            // from this scene, back to the beats on close — never the film's timeline.
            <SceneBeatPreview
              key={`${production.meta.id}/${scene.id}`}
              world={world}
              production={production}
              sceneId={scene.id}
              {...(linkedShotId === null ? {} : { startShotId: linkedShotId })}
              onClose={() => setView("storyboard")}
            />
          ) : (
            <ScenePreview
              key={`${production.meta.id}/${scene.id}`}
              production={production}
              scene={scene}
              artifacts={artifacts}
              boards={acceptedBoardPack.ok ? acceptedBoardPack.boards : []}
              worldId={world.meta.worldId}
              worldSlug={world.meta.slug}
              sheets={world.sheets}
              aspect={aspect}
              onEditShot={(shotId) => navigate(shotPage(shotId))}
              onOpenShotInGenerator={(shotId) => openGenerator({ kind: "shot", shotId })}
              {...(linkedShotId === null ? {} : { startShotId: linkedShotId })}
            />
          )}
          <PlansPanel
            worldId={world.meta.worldId}
            prodId={production.meta.id}
            sceneId={scene.id}
            refused={planError}
          />
          <footer className="fy-sw__footer">
            <span className="fy-sw__save" role="status" data-pending={commandPending || staged !== undefined || connection !== "open" || undefined}>
              {connection === "open" && !commandPending && staged === undefined ? null : <><span aria-hidden="true" />{connection !== "open" ? "Disconnected" : commandPending ? "Saving…" : "Changes awaiting review"}</>}
            </span>
            {episode === undefined ? null : <button type="button" className="fy-sw__back" onClick={() => navigate(`/w/${world.meta.worldId}/p/${production.meta.id}/episodes/${episode.id}`)}>Back to episode <span aria-hidden="true">→</span></button>}
          </footer>
        </main>

        <SceneDock open={dock} onOpen={() => setDock(true)} onClose={() => setDock(false)}>
          <ProductionConversation
            worldId={world.meta.worldId}
            productionId={production.meta.id}
            entry={{ kind: "scene", productionId: production.meta.id, sceneId: scene.id }}
            subject={conversationSubject}
            dock={{
              title: dockTitle,
              subject: dockSubject,
              conversationFirst: true,
              ...(thumbnailSrc === null || focused === undefined
                ? {}
                : { thumbnail: { src: thumbnailSrc, alt: `Frame for shot ${focused.number}` } }),
              onPutAway: () => setDock(false),
              // The title flips between the shot in hand and the whole scene (§10 of the notes).
              onToggleSubject: () => {
                if (focused !== undefined) setSubject({ kind: "scene" });
                else if (lastShotSubject.current !== null && workingShots.some((shot) => shot.id === lastShotSubject.current)) {
                  setSubject({ kind: "shot", shotId: lastShotSubject.current as never });
                }
              },
              prompts: reviewTab === "Takes" ? ["Prepare a Take Score estimate at 480p", "Check the returned takes for this scene"]
                : reviewTab === "Animatic" ? ["What needs fixing before I approve?", "Check continuity between shots"]
                : reviewTab === "Performances" ? ["Which lines still need readings?", "Check who speaks on screen"]
                : focused === undefined
                // A scene begins Untitled (R-37), and the dock is where it gets a name (R-38).
                ? [...(scene.title === "Untitled" ? ["Name this scene"] : []), "What is missing from this scene?", playsAsBeats ? "Which beats need a picture?" : "Which shots need a frame?"]
                : [`Tighten shot ${focused.number}`, `What does shot ${focused.number} need?`],
              shotLabel,
              ...(focused === undefined ? {} : { subjectPrefix: `About shot ${focused.number}:`, about: `shot ${focused.number}` }),
            }}
            openingNote="opening…"
            emptyLine={`Nothing written with Arke for scene ${scene.number} yet.`}
            placeholder={`Ask Arke about ${focused === undefined ? "this scene" : `shot ${focused.number}`}…`}
            onSelectShot={(shotId) => setSubject({ kind: "shot", shotId })}
            {...(staged === undefined
              ? { pointsEmpty: "Nothing understood yet. As you talk, what Arke takes from the scene appears here." }
              : {
                   side: (
                     <>
                      <StagedDecision
                        worldId={world.meta.worldId}
                        subject={`scene ${scene.number}`}
                        staged={staged}
                        items={[
                          ...workingShots
                            .filter((shot) => stagedShotIds.has(shot.id))
                            .map((shot) => ({ label: `Shot ${shot.number} · ${shot.title}`, meta: newShotIds.has(shot.id) ? "new" : "changed" })),
                          ...removedShots.map((shot) => ({ label: `Shot ${shot.number} · ${shot.title}`, meta: "remove" })),
                        ]}
                      />
                    </>
                  ),
                })}
          />
        </SceneDock>
        <GenerateFramesDialog
          open={generateTarget !== null}
          state={state}
          world={world}
          production={production}
          scene={scene}
          aspect={aspect}
          videoModel={videoModel}
          {...(generateTarget?.shotId === undefined ? {} : { shotId: generateTarget.shotId })}
          returnFocus={generateReturnFocus}
          onClose={() => setGenerateTarget(null)}
          // A scene-wide run hands a film to the Cut to assemble; a visual novel has no cut to
          // assemble, its pictures play as beats, so it stays on the beats (codex round 6). A
          // production cut to a song stays on the scene too: its shots are placed by the person at
          // the song's times, the authority refuses to assemble them, and the hand-off showed a
          // refusal for an edit nobody asked for and took the person off a scene they were still
          // working through (issue 3151).
          onStarted={() => { if (generateTarget?.shotId === undefined && !playsAsBeats && production.spine === null) navigate(`/w/${world.meta.worldId}/p/${production.meta.id}/cut?assemble=${scene.id}`); }}
        />
        {openMember === null ? null : (
          <CharacterDialog
            key={openMember}
            world={world}
            production={production}
            scene={scene}
            sheetId={openMember}
            locked={locked}
            onClose={closeDoor}
            onWrite={write}
          />
        )}
        {/* Held by the place's id: a place that leaves under the dialog takes the dialog with it. */}
        {openPlace !== null && openPlace === scene.inherits?.location ? (
          <LocationDialog
            world={world}
            production={production}
            scene={scene}
            onClose={closeDoor}
            // Change location is the picker in its third title (R-19); the dialog steps aside
            // for it and the door's focus comes back when the picker closes.
            onChangeLocation={() => { setOpenPlace(null); setPicker("change-location"); }}
          />
        ) : null}
        {picker === null ? null : (
          <CastPicker
            world={world}
            production={production}
            scene={scene}
            mode={picker}
            onPick={(sheetId) => {
              // A press adds and closes (R-4): a member with the time it was added, or the place.
              // A write the page refuses — a proposal staged, a command in flight — leaves the
              // picker open rather than closing on nothing.
              const sent = write(picker === "character"
                ? { kind: "edit-scene", cast: { [sheetId]: { added: new Date().toISOString() } } }
                : { kind: "edit-scene", inherits: { location: sheetId } });
              if (sent) closeDoor();
            }}
            // No location writes the explicit null edit-scene already clears with; the scene's
            // view attachment on the old place is released in the same commit (scene-commands).
            onClear={() => { if (write({ kind: "edit-scene", inherits: { location: null } })) closeDoor(); }}
            onClose={closeDoor}
          />
        )}
        <ShotLightbox
          worldId={world.meta.worldId}
          locked={locked}
          review={reviewingRun !== null}
          {...(reviewingRun === null ? {} : { reviewShotIds: reviewingRun.shots })}
          retry={shotId => {
            if (!retryRun || locked) return null;
            const view = frameRunShotState(retryRun, shotId);
            if (!view) return null;
            const finalization = finalizationRetryJobId(retryRun, view.stepIndex, state?.app.jobs ?? []);
            if (finalization) return () => retryJobFinalization(finalization);
            if (retryRun.run.sceneVersion !== scene.version) return null;
            return retryForShot(retryRun, view, shotId, world.meta.worldId, production.meta.id);
          }}
          scene={scene}
          production={production}
          artifacts={artifacts}
          worldSlug={world.meta.slug}
          aspect={aspect}
          shotId={lightboxShotId}
          onClose={() => { setLightboxShotId(null); setReviewingRun(null); }}
          onSelectShot={(shotId) => {
            setLightboxShotId(shotId);
            setSubject({ kind: "shot", shotId: shotId as never });
          }}
          onEditShot={(shotId) => navigate(shotPage(shotId))}
          onOpenInGenerator={(shotId) => openGenerator({ kind: "shot", shotId })}
        />
        <BoardSheet
          board={selectedBoard}
          scene={workingScene}
          production={production}
          artifacts={artifacts}
          runs={sceneRuns}
          aspect={aspect}
          capSec={capSec}
          worldId={world.meta.worldId}
          worldSlug={world.meta.slug}
          returnFocus={boardSheetTrigger}
          onClose={() => setBoardSheetKey(null)}
        />
      </div>
    </SelectionProvider>
  );
}

/** Shots, in run order, that one of the run's own jobs put a frame on. */
function producedShots(run: FrameRunState, artifacts: readonly ArtifactSidecar[]): string[] {
  const jobs = new Set(run.run.steps.flatMap((step) => (step.jobId === null ? [] : [`frame-run:${step.jobId}`])));
  return (
    run.run.steps
      .flatMap((step) => step.updateShotIds)
      .filter((shotId) =>
        artifacts.some(
          (artifact) =>
            artifact.kind === "image" && artifact.origin.by === "system" && jobs.has(artifact.origin.producedBy) && artifact.links.includes(shotId),
        ),
      ).filter((shotId, index, ids) => ids.indexOf(shotId) === index)
  );
}
