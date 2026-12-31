import { ProductionSpend } from "../../components/production-spend.js";
import { SceneBackRow, SceneDock, SceneRenameSheet, useSceneDock } from "./responsive-chrome.js";
import { FOLD_QUERY, useMediaQuery, usePhone } from "../../lib/media-query.js";
import { Suspense, useEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject } from "react";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import {
  BEFORE_SHOT_NAMES,
  DEFAULT_SHOT_SEC,
  productionStyleFor,
  promptFor,
  sceneUnderLook,
  scorePromptFor,
  takeMediaFacts,
  beatPictureShotId,
  orderedShots,
  productionAspect,
  productionShape,
  resolvedShotStaging,
  shotCardState,
  shotCoverage,
  stagingMotionWord,
  type ArtifactSidecar,
  type FrameRunState,
  type ProductionBundle,
  type SceneRecord,
  type Shot,
  type WorldBundle,
  type WorldChatSubject,
} from "@arke-studio/contracts";
import { productionModel, resolveModel } from "../../components/dispatch-bar.js";
import { ProductionConversation, StagedDecision } from "../../components/conversation.js";
import { EmptyState, Screen } from "../../components/layout.js";
import { Button } from "../../components/ui.js";
import { ChevronLeft, ChevronRight, ImageMark, Maximize2, More, Pencil } from "../../components/icons.js";
import { mediaUrl } from "../../lib/media.js";
import { acceptTake, clearShotFrame, decideConversationAction, frameRunCommand, importShotFrame, sendBenchOpenSubject, subscribeBenchSubjectOpened, useClientState, useStore } from "../../lib/store.js";
import { acceptedTakeId, takesForShot, useProduction } from "../../lib/selectors.js";
import { useBlockDigests } from "../storyboard.js";
import { boardsForScene, shotFramePath } from "./boards.js";
import { CharacterDialog } from "./character-dialog.js";
import { canImportShotFrame, FrameActions } from "./frame-actions.js";
import { frameRunShotState, GenerateFramesDialog } from "./frame-run.js";
import { ShotLightbox } from "./lightbox.js";
import { stagedShotChanges, useSceneWriter, type SceneWriter } from "./scene-writer.js";
import { BodyLayer } from "../../components/body-layer.js";
import { SelectionProvider, type WorkspaceSubject } from "./selection.js";
import { ShotFields } from "./shot-fields.js";
import { preloadable } from "../../lib/preloadable.js";
import { TakeChecks } from "../../components/take-checks.js";
import { takeMediaView } from "../../lib/take-presentation.js";
import { useSceneScore } from "./score.js";
import { FIX_ASKS, shotBeforeChecks } from "../../lib/shot-checks.js";
import { pendingScoreProposal } from "../../lib/score-proposal.js";
import { useGlobalChat } from "../../components/global-chat-context.js";
import { SceneStage } from "./stage.js";

// Shot Direction shares the Direct lanes. Keep both out of the startup bundle.
const ShotDirection = preloadable(() => import("./shot-direction.js").then(m => m.ShotDirection));

/**
 * The shot as a page (design turn 145, SPEC-036 as amended): the route 97's Advanced sheet used,
 * now the one home of everything the row does not hold. The scene lists its shots; a shot is
 * opened here, never unfolded in the list.
 */
export function ShotPage() {
  const { worldId, prodId, sceneId, shotId } = useParams();
  const { world, production } = useProduction(worldId, prodId);
  const record = production?.scenes.find((candidate) => candidate.id === sceneId);
  // Open in generator answers by request id, and the person may step the filmstrip before it
  // does. The workspace below is keyed by shot, so the pending request lives here, on the route
  // element that outlives the step, and the answer still opens the session it made.
  const pendingGenerator = useRef<PendingGenerator | null>(null);
  // The lightbox's arrows walk the scene by opening the neighbouring shot's page; kept here, the
  // box stays open across that step instead of closing with the workspace it was opened in.
  const [lightbox, setLightbox] = useState(false);
  if (world && production && record && shotId !== undefined) {
    // A shot that has gone — deleted from the list, or an address that never named one — lands
    // on its scene rather than on a page about nothing.
    if (!orderedShots(record).some((shot) => shot.id === shotId)) {
      return <Navigate to={`/w/${world.meta.worldId}/p/${production.meta.id}/scenes/${record.id}`} replace />;
    }
    return <SceneShots key={`${world.meta.worldId}/${production.meta.id}/${record.id}`} world={world} production={production} scene={record} shotId={shotId} pendingGenerator={pendingGenerator} lightbox={lightbox} setLightbox={setLightbox} />;
  }
  return (
    <Screen id="shot">
      <EmptyState title="Opening the shot…" />
    </Screen>
  );
}

/**
 * The scene's writer, keyed by scene and shared by every shot page under it: a write sent
 * before a step of the filmstrip is still the one in flight on the next shot, so the next edit
 * waits for the version rather than going out against the same base and coming back stale.
 */
function SceneShots({
  world,
  production,
  scene,
  shotId,
  pendingGenerator,
  lightbox,
  setLightbox,
}: {
  world: WorldBundle;
  production: ProductionBundle;
  scene: SceneRecord;
  shotId: string;
  pendingGenerator: MutableRefObject<PendingGenerator | null>;
  lightbox: boolean;
  setLightbox: (open: boolean) => void;
}) {
  const writer = useSceneWriter(world, production, scene);
  return <ShotWorkspace key={shotId} world={world} production={production} scene={scene} shotId={shotId} writer={writer} pendingGenerator={pendingGenerator} lightbox={lightbox} setLightbox={setLightbox} />;
}

type PendingGenerator = { requestId: string; sceneKey: string };
/** The shot page's views: the shot, its Direction (turn 292g) and the Stage (turn 145). */
type ShotView = "shot" | "direction" | "stage";

function ShotWorkspace({
  world,
  production,
  scene,
  shotId,
  writer,
  pendingGenerator,
  lightbox,
  setLightbox,
}: {
  world: WorldBundle;
  production: ProductionBundle;
  scene: SceneRecord;
  shotId: string;
  writer: SceneWriter;
  pendingGenerator: MutableRefObject<PendingGenerator | null>;
  lightbox: boolean;
  setLightbox: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const state = useClientState();
  const connection = useStore().connection;
  const digests = useBlockDigests(scene);
  const { workingScene, staged, write, locked, commandPending, refusalVersion, sceneFile } = writer;
  // The page reads the staged scene, as the list does — unless the staged proposal removes the
  // very shot the address names, when it reads the accepted record so the page, the selection
  // and the dock stay about one shot until the proposal is decided.
  const workingShots = orderedShots(workingScene);
  const pageScene = workingShots.some((candidate) => candidate.id === shotId) ? workingScene : scene;
  const shots = orderedShots(pageScene);
  const index = shots.findIndex((candidate) => candidate.id === shotId);
  const shot: Shot = shots[index]!;
  const previous = index > 0 ? shots[index - 1] ?? null : null;
  const next = shots[index + 1] ?? null;
  const changes = staged === undefined ? null : stagedShotChanges(scene, workingScene);
  const artifacts: readonly ArtifactSidecar[] = world.artifacts;
  const aspect = productionAspect(production.meta);
  const slug = world.meta.slug;
  const scenePath = `/w/${world.meta.worldId}/p/${production.meta.id}/scenes/${scene.id}`;
  // The view rides in the address, so a filmstrip press keeps it and a link can open the Stage
  // of a shot directly; it is still not a setting.
  // A film's shot has its Direction between Shot and Stage (design turn 292g); a beat of a visual novel has none.
  const directs = !productionShape(production.meta).playsAsBeats;
  const asked = searchParams.get("view");
  const view: ShotView = asked === "stage" ? "stage" : asked === "direction" && directs ? "direction" : "shot";
  const setView = (target: ShotView) => {
    const params = new URLSearchParams(searchParams);
    if (target === "shot") params.delete("view");
    else params.set("view", target);
    setSearchParams(params, { replace: true });
  };
  const shotPath = (target: string, targetView: ShotView = view) => `${scenePath}/shots/${target}${targetView === "shot" ? "" : `?view=${targetView}`}`;
  const goTo = (target: string) => navigate(shotPath(target));

  // Full screen (SPEC-044 R-37, R-38): session state, never written. The Stage stays where it
  // is in the tree and the page around it steps aside by CSS, so its draft survives the move.
  const [full, setFull] = useState(false);
  const fullscreen = full && view === "stage";
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && document.querySelector("dialog[open]") === null) setFull(false);
    };
    document.addEventListener("keydown", onKey);
    const chrome = [...document.querySelectorAll(".fy-prodrail, .fy-titlebar")];
    for (const element of chrome) element.setAttribute("inert", "");
    return () => {
      document.removeEventListener("keydown", onKey);
      for (const element of chrome) element.removeAttribute("inert");
    };
  }, [fullscreen]);

  // The one selection the Stage reads (R-25): on this page it is the shot the address names, and
  // choosing another is a navigation rather than a state.
  const selection = useMemo(
    () => ({
      subject: { kind: "shot", shotId } as WorkspaceSubject,
      select: (subject: WorkspaceSubject) => {
        if (subject.kind === "shot" && subject.shotId !== shotId) void navigate(shotPath(subject.shotId));
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shotId, view, scenePath],
  );

  const [dock, setDock] = useSceneDock();
  const [renameOpen, setRenameOpen] = useState(false);
  const phone = usePhone();
  const fold = useMediaQuery(FOLD_QUERY);
  // The Stage is its own workspace in the page (turn 231a): its head is the page's one line, and
  // the title block, filmstrip, footer and dock step away while it is open. Round 92 measured the
  // viewport they left at 668 × 180 in a 1360 × 900 window. Chat still opens from the title bar and
  // narrows the page, so the viewport gives way and the inspector keeps its width. Leaving the
  // Stage draws them again as they were, the dock's own open state untouched. Phone and Fold keep
  // their layouts (turns 168 and 202).
  const workspace = view === "stage" && !phone && !fold;
  const [primarySlot, setPrimarySlot] = useState<HTMLDivElement | null>(null);
  const [generating, setGenerating] = useState(false);
  const [openMember, setOpenMember] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(shot.title);
  // Enter and Escape both unmount the input, and the blur that unmounting fires must not commit
  // a second time — or commit at all after an Escape. One flag, set by whichever key settled it.
  const titleSettled = useRef(false);
  const sceneKey = `${world.meta.worldId}/${production.meta.id}/${scene.id}`;
  const [generatorPending, setGeneratorPending] = useState(() => pendingGenerator.current?.sceneKey === sceneKey);
  const [generatorError, setGeneratorError] = useState<string | null>(null);
  const generateReturnFocus = useRef<HTMLElement>(null);
  const doorFocus = useRef<HTMLElement | null>(null);
  const variantsTrigger = useRef<HTMLButtonElement | null>(null);
  const variantsDialog = useRef<HTMLDialogElement | null>(null);
  const titleTrigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  const currentKey = useRef(sceneKey);
  currentKey.current = sceneKey;
  useEffect(() => { setTitleDraft(shot.title); }, [shot.title, refusalVersion]);
  useEffect(() => {
    if (openMember === null) doorFocus.current?.focus();
  }, [openMember]);

  // The frame: the same resolution the row uses, so the page never disagrees with the list. A
  // visual novel's beat that keeps the picture before shows that picture, as the rows, the
  // preview and the export do (turn 174); its own frame is never played (codex round 6).
  const playsAsBeats = productionShape(production.meta).playsAsBeats;
  const pictureShotId = playsAsBeats ? beatPictureShotId(shots, shot.id) : shot.id;
  const samePicture = pictureShotId !== shot.id;
  const frame = shotFramePath(production, artifacts, pictureShotId);
  const src = slug === undefined || frame.path === null ? null : mediaUrl(slug, frame.path);
  const takes = takesForShot(production, shot.id);
  const frameVariants = takes.filter((take) => (take.kind === "frame" || take.kind === "still") && take.media !== undefined);
  const durationSec = shot.durationSec ?? DEFAULT_SHOT_SEC;
  const resolvedModel = resolveModel(state, "video", undefined, productionModel(state, production.meta.id, "video"));
  const videoModel = resolvedModel.stranded ?? resolvedModel.model;
  // The board this shot cuts into (issue 1824): the same packing the scene's boards use, so the
  // Stage's Board view and the Bench's board session are one board.
  const boardCap = videoModel?.limits.maxDurationSec ?? 10;
  const boardPanels = videoModel?.limits.storyboardPanels;
  const stageBoard = useMemo(() => {
    const pack = boardsForScene({ scene: pageScene, production, artifacts, sheets: world.sheets, capSec: boardCap, ...(boardPanels !== undefined ? { panelCap: boardPanels } : {}) });
    const board = pack.ok ? pack.boards.find((candidate) => candidate.memberShotIds.includes(shot.id)) : undefined;
    return board === undefined || board.memberShotIds.length < 2 ? null : { letter: board.letter, memberShotIds: board.memberShotIds, capSec: boardCap };
  }, [pageScene, production, artifacts, world.sheets, boardCap, boardPanels, shot.id]);
  // The Score the shot's Direction reads (turn 292g): the scene as it would stand, its beats from its
  // boards until it records its own, as the scene page reads it.
  const directionBoards = useMemo(() => boardsForScene({ scene: pageScene, production, artifacts, sheets: world.sheets, capSec: boardCap, ...(boardPanels !== undefined ? { panelCap: boardPanels } : {}) }),
    [pageScene, production, artifacts, world.sheets, boardCap, boardPanels]);
  const directionScore = useSceneScore({ scene: pageScene, production, sheets: world.sheets, boardPack: directionBoards });
  const directionChecks = view === "direction" ? shotBeforeChecks({ world, production, scene: pageScene, shot, model: videoModel }) : [];
  const globalChat = useGlobalChat();
  // Arke's Score for this scene, waiting on its card in the shot's conversation: shown in grey (turn 292g).
  const scoreProposal = view === "direction" ? pendingScoreProposal(state?.worldChat, production.meta.id, scene.id) : null;
  // The take come back to the shot's page (turn 292h): its newest clip, played and accepted from here.
  // Only a take with its media: one still being made, or that failed, has nothing to play or accept.
  // A board's take is a segment of the board's clip, its bytes the board's (codex on PR 3524).
  const clipTakes = takes.filter((candidate) => candidate.kind === "clip" && takeMediaView(production, candidate) !== null).sort((a, b) => a.dispatchedAt.localeCompare(b.dispatchedAt));
  const directionTake = clipTakes.at(-1);
  const directionTakeView = directionTake === undefined ? null : takeMediaView(production, directionTake);
  const directionTakePoster = directionTakeView === null || slug === undefined ? null : mediaUrl(slug, directionTakeView.posterPath);
  // The prompt a take of the shot would be sent: the Score's, translated by code (turn 291 rule 12),
  // else the shot's own words assembled, or written by hand, as the bench sends them.
  const directionPrompt = view !== "direction" ? null
    : scorePromptFor({ sheets: world.sheets, look: production.meta.look, scene: pageScene, shot, family: videoModel?.family ?? "", aspect })
      ?? promptFor(world.meta, world.sheets, sceneUnderLook(pageScene, production.meta.look), shot, productionStyleFor(production.meta, world.artDirection.description), undefined, "video").text;
  // Words for Arke, put in the composer for the person to send; the dock opens to show them.
  const askArke = (text: string) => {
    const surface = globalChat?.forPage();
    if (globalChat && surface) {
      globalChat.setValue(surface.key, "draft", text);
      globalChat.open(surface);
      return;
    }
    setDock(true);
  };
  const sceneRuns = [...(state?.frameRuns ?? [])]
    .filter((candidate) => candidate.worldId === world.meta.worldId && candidate.productionId === production.meta.id && candidate.run.sceneId === scene.id && candidate.run.dismissed !== true)
    .sort((left, right) => right.run.createdAt.localeCompare(left.run.createdAt));
  const frameRun: FrameRunState | null = sceneRuns.find((candidate) => candidate.status === "active" || candidate.status === "paused")
    ?? sceneRuns.find((candidate) => candidate.status === "completed")
    ?? null;
  const runState = frameRunShotState(frameRun, shot.id);
  const coverage = shotCoverage(shot, digests);
  const accepted = acceptedTakeId(production, shot.id);
  const cardState = shotCardState({
    blankScript: shot.description.trim() === "",
    // A visual novel's beat plays its picture; a clip accepted on its shot is read by nothing.
    clipAccepted: !playsAsBeats && accepted !== null && takes.find((take) => take.id === accepted)?.kind === "clip",
    hasFrame: frame.hasFrame,
    coverage,
  });
  // The state word on the view row (138's exceptions, said once): what is happening to the frame,
  // else what the shot has — the row's own ladder, in words.
  const stateWord = runState !== null && (runState.status === "queued" || runState.status === "submitting" || runState.status === "running" || runState.status === "not-enqueued")
    ? { word: "Generating…", tone: "pending" }
    : runState?.status === "failed"
      ? { word: "Failed", tone: "failed" }
      : cardState === "needs attention"
        ? { word: "Needs attention", tone: "empty" }
        : cardState === "rendered"
          ? { word: "Clip accepted", tone: "ready" }
          : cardState === "story"
            ? { word: "Needs frame", tone: "empty" }
            : coverage === "changed"
              ? { word: "Script changed", tone: "stale" }
              : { word: "Frame ready", tone: "ready" };
  const staging = shot.staging === undefined ? null : resolvedShotStaging(pageScene, shot.staging);
  const stagingWord = staging === null ? "Not staged" : `v${shot.staging!.version} · ${staging.keys.length} key${staging.keys.length === 1 ? "" : "s"} · ${stagingMotionWord(staging, durationSec)}`;

  useEffect(() => {
    frameRunCommand({ kind: "frame-run-list", worldId: world.meta.worldId, productionId: production.meta.id });
  }, [world.meta.worldId, production.meta.id]);
  useEffect(
    () =>
      subscribeBenchSubjectOpened((event) => {
        const pending = pendingGenerator.current;
        if (pending === null || pending.sceneKey !== currentKey.current || event.worldId !== world.meta.worldId || event.requestId !== pending.requestId) return;
        pendingGenerator.current = null;
        setGeneratorPending(false);
        if (event.sessionId === null) {
          setGeneratorError(event.reason ?? "The generator session could not be prepared.");
          return;
        }
        setGeneratorError(null);
        void navigate(`/w/${world.meta.worldId}/artifacts/bench/${event.sessionId}`);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [navigate, world.meta.worldId],
  );
  useEffect(() => {
    if (connection === "open" || pendingGenerator.current === null) return;
    pendingGenerator.current = null;
    setGeneratorPending(false);
    setGeneratorError("Connection lost - try again.");
  }, [connection]);
  const openGenerator = (mode?: "image" | "video", memberShotIds?: string[]) => {
    if (pendingGenerator.current !== null) return;
    const requestId = sendBenchOpenSubject({
      worldId: world.meta.worldId,
      productionId: production.meta.id,
      sceneId: scene.id,
      subject: memberShotIds === undefined ? { kind: "shot", shotId: shot.id } : { kind: "board", memberShotIds },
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
  // Arke can build a blockout or file a playblast for a shot from the production's chat; the
  // request names the shot, and this page goes to that shot's Stage to carry it out.
  const constructionRequest = state?.stageConstructionRequests?.find((request) => request.worldId === world.meta.worldId && request.productionId === production.meta.id && request.sceneId === scene.id);
  const playblastRequest = state?.stagePlayblastRequests?.find((request) => request.worldId === world.meta.worldId && request.productionId === production.meta.id && request.sceneId === scene.id);
  const requestedShot = constructionRequest?.shotId ?? playblastRequest?.shotId;
  const requestedAction = constructionRequest?.actionId ?? playblastRequest?.actionId;
  useEffect(() => {
    if (requestedShot === undefined) return;
    if (requestedShot !== shot.id) void navigate(shotPath(requestedShot, "stage"));
    else if (view !== "stage") setView("stage");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedAction, requestedShot]);

  const disabled = locked;
  const commitTitle = (value: string) => {
    const title = value.trim();
    if (title === "" || title === shot.title || disabled || !write({ kind: "edit-shot", shotId: shot.id, change: { title } })) setTitleDraft(shot.title);
    setEditingTitle(false);
  };
  const settleTitle = (commit: boolean, value: string) => {
    titleSettled.current = true;
    if (commit) commitTitle(value);
    else { setTitleDraft(shot.title); setEditingTitle(false); }
    requestAnimationFrame(() => titleTrigger.current?.focus());
  };
  const conversationSubject: WorldChatSubject = { kind: "shot", sceneId: scene.id, shotId: shot.id as never };
  const shotLabel = (target: string) => {
    const named = shots.find((candidate) => candidate.id === target);
    return named === undefined ? target : `shot ${named.number}`;
  };
  const episode = production.episodes.find((candidate) => candidate.scenes.includes(scene.id));
  const viewSwitch = (
    <div className="fy-sw__tabs" role="radiogroup" aria-label="View">
      {(["shot", "direction", "stage"] as const).filter((candidate) => candidate !== "direction" || directs).map((candidate) => (
        <button
          key={candidate}
          type="button"
          role="radio"
          aria-checked={view === candidate}
          className="fy-sw__tab"
          data-on={view === candidate ? "true" : undefined}
          onClick={() => setView(candidate)}
        >
          {candidate === "shot" ? playsAsBeats ? "Beat" : "Shot" : candidate === "direction" ? "Direction" : "Stage"}
        </button>
      ))}
    </div>
  );
  const refusal = generatorError === null ? null : <p role="alert" className="fy-swboards__refusal">{generatorError}</p>;

  return (
    <SelectionProvider value={selection}>
      <div className="fy-sw" data-screen="shot" data-testid="shot-page" data-dock={dock ? "true" : "false"} data-workspace={workspace && !fullscreen ? "stage" : undefined} data-full={fullscreen ? "true" : undefined} style={{ "--shot-aspect": aspect.replace(":", " / ") } as CSSProperties}>
        <main className="fy-sw__centre">
          {phone && <SceneBackRow context={`Scene ${scene.number} · ${scene.title}`} title={`${playsAsBeats ? "Beat" : "Shot"} ${shot.number} · ${playsAsBeats && shot.title === "Untitled shot" ? "Untitled beat" : shot.title}`} onBack={() => navigate(`${scenePath}?shot=${shot.id}`)}
            {...(view === "stage" ? { beside: <button type="button" className="fy-scene-back__press" aria-haspopup="dialog" onClick={() => setDock(true)}>Conversation</button> } : {})}>
            <button type="button" disabled={disabled || generatorPending} onClick={() => openGenerator()}>Open in generator</button>
            <button type="button" onClick={() => navigate(`${scenePath}?shot=${shot.id}&view=preview`)}>Play from here</button>
            <button type="button" disabled={disabled} onClick={() => write({ kind: "duplicate-shot", shotId: shot.id })}>Duplicate</button>
            <button type="button" disabled={disabled} onClick={() => setConfirmDelete(true)}>Delete</button>
            <button type="button" onClick={() => setDock(true)}>Ask Arke</button>
            <button type="button" disabled={disabled} onClick={() => setRenameOpen(true)}>Rename</button>
          </SceneBackRow>}
          {renameOpen && <SceneRenameSheet title="Rename shot" value={shot.title} locked={disabled} onClose={() => setRenameOpen(false)} onCommit={title => write({ kind: "edit-shot", shotId: shot.id, change: { title } })} />}
          {fullscreen ? (
            <div className="fy-sw__fullpill">
              {production.meta.title} · {episode === undefined ? "" : `episode ${episode.order} · `}scene {scene.number} · {playsAsBeats ? "beat" : "shot"} {shot.number}
              <i aria-hidden="true" />
              <b>Stage</b>
            </div>
          ) : null}
          {workspace ? refusal : <header className="fy-sw__head">
            <p className="fy-sw__breadcrumb">
              {production.meta.title}
              {episode === undefined ? "" : ` \u00a0/\u00a0 Episode ${episode.order} \u00a0/\u00a0 ${episode.title}`}
              {" \u00a0/\u00a0 "}
              <button type="button" className="fy-shot__crumb" onClick={() => navigate(`${scenePath}?shot=${shot.id}`)}>Scene {scene.number} · {scene.title}</button>
            </p>
            <div className="fy-sw__headline">
              <h1 className="fy-sw__title fy-shot__title">
                {editingTitle ? <span>{playsAsBeats ? "Beat" : "Shot"} {shot.number} ·</span> : null}
                {editingTitle ? (
                  <input
                    className="fy-shot__title-input"
                    aria-label={`Title for shot ${shot.number}`}
                    value={titleDraft}
                    disabled={disabled}
                    autoFocus
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) => setTitleDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" && event.key !== "Escape") return;
                      event.preventDefault();
                      settleTitle(event.key === "Enter", event.currentTarget.value);
                    }}
                    onBlur={(event) => {
                      if (titleSettled.current) { titleSettled.current = false; return; }
                      commitTitle(event.currentTarget.value);
                    }}
                  />
                ) : (
                  <>
                    <span className="fy-shot__title-text">{playsAsBeats ? "Beat" : "Shot"} {shot.number} · {playsAsBeats && shot.title === "Untitled shot" ? "Untitled beat" : shot.title}</span>
                    <button ref={titleTrigger} type="button" className="fy-shot__pencil" aria-label={`Edit title for shot ${shot.number}`} title="Rename" disabled={disabled} onClick={() => { titleSettled.current = false; setEditingTitle(true); }}>
                      <Pencil size={16} />
                    </button>
                  </>
                )}
              </h1>
              <div className="fy-sw__actions">
                <Button
                  variant="primary"
                  size="sm"
                  disabled={disabled || frameRun?.status === "active" || frameRun?.status === "paused"}
                  onClick={(event) => {
                    generateReturnFocus.current = event.currentTarget;
                    setGenerating(true);
                  }}
                >
                  {frame.hasFrame ? "Regenerate" : "Generate frame"}
                </Button>
                <details
                  ref={menu}
                  className="fy-shot__menu"
                  onKeyDown={(event) => {
                    if (event.key !== "Escape" || event.defaultPrevented) return;
                    event.currentTarget.open = false;
                    event.currentTarget.querySelector("summary")?.focus();
                  }}
                  onBlur={(event) => {
                    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
                    event.currentTarget.open = false;
                  }}
                >
                  <summary aria-label={`Actions for shot ${shot.number}`} title="More"><More size={16} /></summary>
                  <div className="fy-shot__menupanel" role="menu">
                    <button type="button" role="menuitem" disabled={disabled || generatorPending} onClick={() => { menu.current?.removeAttribute("open"); openGenerator(); }}>
                      {generatorPending ? "Opening…" : "Open in generator"}
                    </button>
                    <button type="button" role="menuitem" onClick={() => navigate(`${scenePath}?shot=${shot.id}&view=preview`)}>Play from here</button>
                    <button type="button" role="menuitem" disabled={disabled} onClick={() => { menu.current?.removeAttribute("open"); write({ kind: "duplicate-shot", shotId: shot.id }); }}>Duplicate</button>
                    <button type="button" role="menuitem" className="fy-shot__danger" disabled={disabled} onClick={() => { menu.current?.removeAttribute("open"); setConfirmDelete(true); }}>Delete</button>
                  </div>
                </details>
              </div>
            </div>
            {refusal}
            <Filmstrip
              shots={shots}
              playsAsBeats={playsAsBeats}
              current={shot.id}
              production={production}
              artifacts={artifacts}
              slug={slug}
              previous={previous}
              next={next}
              onOpen={goTo}
            />
          </header>}

          {!workspace && <ProductionSpend production={production} sceneId={scene.id} shotId={shot.id} />}

          {workspace ? null : <div className="fy-sw__toolbar">
            {viewSwitch}
            <span className="fy-sw__spacer" />
            {view !== "stage" ? (
              <span className="fy-shot__state" data-tone={stateWord.tone} role="status">
                <span aria-hidden="true" />{stateWord.word}
              </span>
            ) : (
              <>
                <span className="fy-shot__staging" role="status">{stagingWord}</span>
                <button type="button" className="fy-sw__full" title="Full screen" aria-label="Full screen" onClick={() => setFull(true)}>
                  <Maximize2 size={14} />
                </button>
              </>
            )}
          </div>}

          {view === "shot" ? (
            <div className="fy-shot__body">
              <div className="fy-shot__framecol">
                <div className="fy-shot__frame fy-imghost" data-empty={src === null ? "true" : undefined}>
                  {src === null ? (
                    <div className="fy-shot__hatch"><ImageMark size={24} /></div>
                  ) : (
                    <img className="fy-shot__img" alt={shot.title} src={src} draggable={false} />
                  )}
                  <span className="fy-shot__label">{shot.number}</span>
                  <span className="fy-shot__chipmeta">{durationSec}s</span>
                  {samePicture ? <span className="fy-shot__same">Same picture</span> : null}
                  {samePicture ? null : <FrameActions
                    shotNumber={shot.number}
                    title={shot.title}
                    slug={slug}
                    framePath={frame.path}
                    variants={frameVariants.length}
                    disabled={disabled}
                    canUpload={canImportShotFrame()}
                    canClear={frame.pointer}
                    onPreview={() => setLightbox(true)}
                    onVariants={(trigger) => { variantsTrigger.current = trigger; variantsDialog.current?.showModal(); }}
                    onUpload={() => importShotFrame(world.meta.worldId, production.meta.id, shot.id)}
                    onClear={() => clearShotFrame(world.meta.worldId, production.meta.id, shot.id)}
                    readAloud={{ source: { of: "shot", productionId: production.meta.id, sceneId: scene.id, shotId: shot.id }, title: `Shot ${shot.number} · script`, text: shot.description }}
                  />}
                  <dialog
                    ref={variantsDialog}
                    className="fy-swvariants"
                    aria-label={`Frame variants for shot ${shot.number}`}
                    onClose={() => variantsTrigger.current?.focus()}
                    onClick={(event) => { if (event.target === event.currentTarget) variantsDialog.current?.close(); }}
                  >
                    <div className="fy-swvariants__panel">
                      <header>
                        <div>
                          <span>Shot {shot.number} · frame history</span>
                          <h2>{shot.title}</h2>
                        </div>
                        <button type="button" aria-label="Close frame variants" onClick={() => variantsDialog.current?.close()}>Close</button>
                      </header>
                      <div className="fy-swvariants__grid">
                        {frameVariants.map((take) => {
                          const path = `productions/${production.meta.id}/takes/${take.id}/${take.media!}`;
                          const current = production.selections[shot.id]?.startFrameTakeId === take.id || frame.artifact?.links.includes(take.id) === true;
                          return (
                            <article key={take.id} data-current={current ? "true" : undefined}>
                              <img src={slug === undefined ? undefined : mediaUrl(slug, path)} alt={`Variant for shot ${shot.number}`} style={{ aspectRatio: aspect.replace(":", " / ") }} />
                              <div>
                                <span>{take.model}</span>
                                <button type="button" disabled={current || disabled} onClick={() => { acceptTake(world.meta.worldId, production.meta.id, take.id, shot.id); variantsDialog.current?.close(); }}>
                                  {current ? "Current" : "Use frame"}
                                </button>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    </div>
                  </dialog>
                </div>
                <div className="fy-shot__touch-actions">
                  <Button variant="primary" disabled={disabled || frameRun?.status === "active" || frameRun?.status === "paused"} onClick={event => { generateReturnFocus.current = event.currentTarget; setGenerating(true); }}>{frame.hasFrame ? "Regenerate" : "Generate frame"}</Button>
                  <Button variant="outline" disabled={frameVariants.length === 0} onClick={event => { variantsTrigger.current = event.currentTarget; variantsDialog.current?.showModal(); }}>Variants · {frameVariants.length}</Button>
                </div>
                {fold && <div className="fy-shot__primary" ref={setPrimarySlot} />}
              </div>
              <div className="fy-shot__column">
                <ShotFields
                  primarySlot={fold ? primarySlot : null}
                  world={world}
                  production={production}
                  scene={pageScene}
                  shot={shot}
                  previous={previous}
                  digests={digests}
                  locked={disabled}
                  refusalVersion={refusalVersion}
                  onCommand={write}
                  onOpenCharacter={(sheetId, trigger) => { doorFocus.current = trigger; setOpenMember(sheetId); }}
                />
              </div>
            </div>
          ) : view === "direction" ? (
            <Suspense fallback={<p>Opening Direction…</p>}><ShotDirection
              // One shot's document, note and retake: another shot's page starts its own.
              key={shot.id}
              world={world}
              production={production}
              scene={pageScene}
              shot={shot}
              score={directionScore}
              model={videoModel}
              checks={directionChecks}
              locked={disabled}
              onScore={(patch) => write({ kind: "set-score", score: patch })}
              onAskArke={askArke}
              onFix={(item) => askArke(`Before shot ${shot.number}, "${shot.title}", is made: ${BEFORE_SHOT_NAMES[item.id].toLowerCase()} — ${item.says}. ${FIX_ASKS[item.id]} Propose the change; don't make anything.`)}
              onMakeTake={() => openGenerator("video")}
              makeTakePending={generatorPending}
              onOpenBeat={(index) => navigate(`${scenePath}?view=score&beat=${index + 1}`)}
              prompt={directionPrompt}
              take={directionTake === undefined ? null : {
                number: clipTakes.length,
                picture: directionTakePoster,
                durationSec: takeMediaFacts(directionTake).durationSec,
                accepted: accepted === directionTake.id,
                // With the world's photos, so a likeness found before a main photo changed reads as unanswered, as on Generate.
                checks: <TakeChecks worldId={world.meta.worldId} production={production} take={directionTake} kits={world} />,
                onOpen: () => navigate(`/w/${world.meta.worldId}/p/${production.meta.id}/generate?shot=${shot.id}`),
                onAccept: () => acceptTake(world.meta.worldId, production.meta.id, directionTake.id, shot.id),
              }}
              proposal={scoreProposal === null ? null : {
                score: scoreProposal.score,
                onKeep: () => { decideConversationAction(scoreProposal.worldId, scoreProposal.conversationId, scoreProposal.actionId, scoreProposal.seq, scoreProposal.status, "approve"); },
                onDiscard: () => { decideConversationAction(scoreProposal.worldId, scoreProposal.conversationId, scoreProposal.actionId, scoreProposal.seq, scoreProposal.status, "deny"); },
              }}
            /></Suspense>
          ) : (
            <SceneStage
              head={workspace}
              {...(workspace && !fullscreen ? { views: viewSwitch, onFullscreen: () => setFull(true) } : {})}
              fullscreen={fullscreen ? { leave: () => setFull(false) } : null}
              scene={pageScene}
              production={production}
              world={world}
              aspect={aspect}
              sceneFile={sceneFile}
              locked={disabled}
              generatorPending={generatorPending}
              onCommand={write}
              onRenderShot={() => openGenerator("video")}
              board={stageBoard}
              onRenderBoard={(memberShotIds) => openGenerator("video", memberShotIds)}
              {...(constructionRequest ? { constructionRequest } : {})}
              {...(playblastRequest ? { playblastRequest } : {})}
            />
          )}
          {workspace ? null : <footer className="fy-sw__footer">
            <span className="fy-sw__save" role="status" data-pending={commandPending || staged !== undefined || connection !== "open" || undefined}>
              {connection === "open" && !commandPending && staged === undefined ? null : <><span aria-hidden="true" />{connection !== "open" ? "Disconnected" : commandPending ? "Saving…" : "Changes awaiting review"}</>}
            </span>
            <button type="button" className="fy-sw__back" onClick={() => navigate(`${scenePath}?shot=${shot.id}`)}>Back to scene <span aria-hidden="true">→</span></button>
          </footer>}
        </main>

        <SceneDock open={dock} away={workspace} onOpen={() => setDock(true)} onClose={() => setDock(false)} stage={view === "stage"}>
          <ProductionConversation
            worldId={world.meta.worldId}
            productionId={production.meta.id}
            entry={{ kind: view === "stage" ? "stage" : "shot", productionId: production.meta.id, sceneId: scene.id, shotId: shot.id }}
            subject={conversationSubject}
            dock={{
              title: `Arke · Shot ${shot.number}`,
              subject: `${shot.title} · v${scene.version}`,
              conversationFirst: true,
              ...(src === null ? {} : { thumbnail: { src, alt: `Frame for shot ${shot.number}` } }),
              onPutAway: () => setDock(false),
              prompts: [`Tighten shot ${shot.number}`, `What does shot ${shot.number} need?`],
              shotLabel,
              subjectPrefix: `About shot ${shot.number}:`,
              about: `shot ${shot.number}`,
            }}
            openingNote="opening…"
            emptyLine={`Nothing written with Arke for shot ${shot.number} yet.`}
            placeholder={`Ask Arke about shot ${shot.number}…`}
            onSelectShot={goTo}
            {...(staged === undefined || changes === null
              ? { pointsEmpty: "Nothing understood yet. As you talk, what Arke takes from the shot appears here." }
              : {
                  side: (
                    <StagedDecision
                      worldId={world.meta.worldId}
                      subject={`scene ${scene.number}`}
                      staged={staged}
                      items={[
                        ...workingShots
                          .filter((candidate) => changes.stagedShotIds.has(candidate.id))
                          .map((candidate) => ({ label: `Shot ${candidate.number} · ${candidate.title}`, meta: changes.newShotIds.has(candidate.id) ? "new" : "changed" })),
                        ...changes.removedShots.map((candidate) => ({ label: `Shot ${candidate.number} · ${candidate.title}`, meta: "remove" })),
                      ]}
                    />
                  ),
                })}
          />
        </SceneDock>
        <GenerateFramesDialog
          open={generating}
          state={state}
          world={world}
          production={production}
          scene={scene}
          aspect={aspect}
          videoModel={videoModel}
          shotId={pictureShotId}
          returnFocus={generateReturnFocus}
          onClose={() => setGenerating(false)}
        />
        <ShotLightbox
          worldId={world.meta.worldId}
          locked={disabled}
          scene={scene}
          production={production}
          artifacts={artifacts}
          worldSlug={slug}
          aspect={aspect}
          shotId={lightbox ? shot.id : null}
          onClose={() => setLightbox(false)}
          onSelectShot={(target) => { if (target !== shot.id) goTo(target); }}
          onEditShot={(target) => { setLightbox(false); if (target !== shot.id) goTo(target); }}
          onOpenInGenerator={() => openGenerator()}
        />
        {openMember === null ? null : (
          <CharacterDialog
            key={openMember}
            world={world}
            production={production}
            scene={scene}
            sheetId={openMember}
            locked={locked}
            onClose={() => setOpenMember(null)}
            onWrite={write}
          />
        )}
        {confirmDelete ? (
          <BodyLayer>
            <div className="fy-shot__confirm" role="alertdialog" aria-modal="true" aria-label={`Delete shot ${shot.number}?`}>
              <span>Delete shot {shot.number}?</span>
              <button
                type="button"
                autoFocus
                disabled={disabled}
                onClick={() => {
                  if (write({ kind: "delete-shot", shotId: shot.id })) void navigate(scenePath);
                  setConfirmDelete(false);
                }}
              >
                Delete
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)}>Cancel</button>
            </div>
          </BodyLayer>
        ) : null}
      </div>
    </SelectionProvider>
  );
}

/**
 * The scene's shots under the title (145b): the open one ringed, the ways to its neighbours at
 * the ends and on the arrow keys. It is the row's chevron seen from the other side, and the
 * Stage's stepper.
 */
function Filmstrip({
  shots,
  playsAsBeats,
  current,
  production,
  artifacts,
  slug,
  previous,
  next,
  onOpen,
}: {
  shots: readonly Shot[];
  /** A visual novel's thumb shows the picture its beat shows, kept from the shot before or its own. */
  playsAsBeats: boolean;
  current: string;
  production: ProductionBundle;
  artifacts: readonly ArtifactSidecar[];
  slug: string | undefined;
  previous: Shot | null;
  next: Shot | null;
  onOpen: (shotId: string) => void;
}) {
  const at = shots.findIndex((shot) => shot.id === current) + 1;
  return (
    <nav
      className="fy-shot__strip"
      aria-label={playsAsBeats ? "Beats in this scene" : "Shots in this scene"}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" && previous !== null) { event.preventDefault(); onOpen(previous.id); }
        if (event.key === "ArrowRight" && next !== null) { event.preventDefault(); onOpen(next.id); }
      }}
    >
      <button type="button" className="fy-shot__step" aria-label="Previous shot" disabled={previous === null} onClick={() => previous !== null && onOpen(previous.id)}>
        <ChevronLeft size={12} />
      </button>
      <ol className="fy-shot__thumbs">
        {shots.map((shot) => {
          const frame = shotFramePath(production, artifacts, playsAsBeats ? beatPictureShotId(shots, shot.id) : shot.id);
          const src = slug === undefined || frame.path === null || !frame.hasFrame ? null : mediaUrl(slug, frame.path);
          return (
            <li key={shot.id}>
              <button
                type="button"
                className="fy-shot__thumb"
                data-empty={src === null ? "true" : undefined}
                aria-current={shot.id === current ? "true" : undefined}
                aria-label={`${playsAsBeats ? "Beat" : "Shot"} ${shot.number} · ${shot.title}`}
                title={`${playsAsBeats ? "Beat" : "Shot"} ${shot.number} · ${shot.title}`}
                onClick={() => onOpen(shot.id)}
              >
                {src === null ? <ImageMark size={14} /> : <img src={src} alt="" draggable={false} />}
                <span aria-hidden="true">{shot.number}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <button type="button" className="fy-shot__step" aria-label="Next shot" disabled={next === null} onClick={() => next !== null && onOpen(next.id)}>
        <ChevronRight size={12} />
      </button>
      <span className="fy-sw__spacer" />
      <span className="fy-shot__count">{playsAsBeats ? "Beat" : "Shot"} {at} of {shots.length}</span>
    </nav>
  );
}
