import { useCompact, usePhone } from "../lib/media-query.js";
import { RejectTakeChoice } from "../components/reject-take-choice.js";
import { TakeChecks } from "../components/take-checks.js";
import { PageSheet } from "../components/page-sheet.js";
import { ProductionConversation } from "../components/conversation.js";
import { useGlobalChat } from "../components/global-chat-context.js";
import { ModelsCard } from "../components/models-card.js";
import { downloadMedia } from "../lib/download.js";
import {
  BEFORE_SHOT_NAMES,
  beforeShotCount,
  frameDispatchFor,
  LOOK_PRESET_NAMES,
  lookLine,
  modelCapabilityCopy,
  orderedShots,
  productionAspect,
  takeMediaFacts,
  type BeforeShotCheck,
  type CompiledPass,
  type TakeMediaMeasurements,
  type Take,
} from "@arke-studio/contracts";
import { BeforeShotChecks } from "../components/before-shot-checks.js";
import { ScoreSent } from "../components/score-sent.js";
import { FIX_ASKS, shotBeforeChecks, shotBoardOf } from "../lib/shot-checks.js";

import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { productionModel } from "../components/dispatch-bar.js";
import { BenchPlayer } from "../components/bench-player.js";
import { PlaySolid, Plus, More, Sparkle } from "../components/icons.js";
import { EmptyState } from "../components/layout.js";
import { Portrait, sheetPortraitPath } from "../components/portrait.js";
import { Button, Select } from "../components/ui.js";
import { seconds, shortDateTime, usd } from "../lib/format.js";
import { acceptedTakeId, artifactById, shotById, shotLabel, shotNumberOf, takeDecisions, takesForShot, useProduction } from "../lib/selectors.js";
import {
  acceptTake,
  setProductionModel,
  sendBenchOpenSubject,
  subscribeBenchSubjectOpened,
  useStore,
  useStoreSelector,
} from "../lib/store.js";
import { mediaUrl } from "../lib/media.js";
import { decisionTone, takeMediaPath, takeMediaView } from "../lib/take-presentation.js";
import { carriedSubjects } from "./production-cast.js";
import { TakesView } from "./production-takes.js";
import { ShotReviewDesk } from "./shot-review-desk.js";
import { filmReviewTargets } from "../lib/film-review.js";

export function GenerateScreen() {
  const global = useGlobalChat();
  const { worldId, prodId } = useParams();
  const phone = usePhone();
  const compact = useCompact();
  const [reject, setReject] = useState<Take | null>(null);
  const [takeMenu, setTakeMenu] = useState(false);
  const [modelsOpen, setModelsOpen] = useState(false);
  const [benchArke, setBenchArke] = useState(false);
  const [benchArkeSeen, setBenchArkeSeen] = useState(false);
  const { world, production } = useProduction(worldId, prodId);
  const { connection, state } = useStore();
  const navigate = useNavigate();
  const ownerKey = `${worldId ?? ""}/${prodId ?? ""}`;
  const currentOwnerKey = useRef(ownerKey);
  currentOwnerKey.current = ownerKey;
  const pendingGenerator = useRef<{ requestId: string; ownerKey: string; shotId: string } | null>(null);
  const [generatorPending, setGeneratorPending] = useState(false);
  const [generatorError, setGeneratorError] = useState<{ ownerKey: string; shotId: string; reason: string } | null>(null);
  const [downloadError, setDownloadError] = useState<{ mediaKey: string; reason: string } | null>(null);
  // The workspace's second lens (design 55a): the same frame/still takes, seen as a set.
  // Deep-linkable — the retired /stills address redirects here with the lens on.
  const [searchParams, setSearchParams] = useSearchParams();
  const contactLens = searchParams.get("view") === "stills";
  const shots = production?.scenes.flatMap((s) => orderedShots(s)) ?? [];
  const [selectedShotId, setSelectedShotId] = useState<string | null>(null);
  const [selectedTakeId, setSelectedTakeId] = useState<string | null>(null);
  /* The bench honours the address the same way the takes view does (review 2026-08-22). */
  const benchAsked = searchParams.get("shot");
  const shotId =
    selectedShotId ??
    (benchAsked !== null && shots.some((s) => s.id === benchAsked) ? benchAsked : null) ??
    shots[0]?.id ??
    null;
  const shot = shots.find((s) => s.id === shotId) ?? null;
  const found = production?.scenes.find((s) => orderedShots(s).some((x) => x.id === shotId)) ?? null;
  const scene = found;
  const takes = production && shotId ? takesForShot(production, shotId) : [];
  const decisions = production ? takeDecisions(production) : {};
  const accepted = production && shotId ? acceptedTakeId(production, shotId) : null;
  const take =
    takes.find((t) => t.id === selectedTakeId) ??
    (accepted ? takes.find((t) => t.id === accepted) : undefined) ??
    takes[takes.length - 1] ??
    null;
  const slug = world?.meta.slug;
  const view = production && take ? takeMediaView(production, take) : null;
  const mediaKey = `${ownerKey}/${take?.id ?? ""}/${slug ?? ""}/${view?.sourcePath ?? ""}`;
  const currentMediaKey = useRef(mediaKey);
  currentMediaKey.current = mediaKey;
  const [measured, setMeasured] = useState<{ key: string; info: TakeMediaMeasurements } | null>(null);
  const observeMedia = (info: TakeMediaMeasurements | null) => {
    // A late event from the previous take must not replace this take's observation.
    if (currentMediaKey.current === mediaKey) setMeasured(info === null ? null : { key: mediaKey, info });
  };
  const facts = take ? takeMediaFacts(take, measured?.key === mediaKey ? measured.info : {}) : null;
  const takeDuration = facts?.durationSec === undefined ? undefined : seconds(facts.durationSec);
  const takeShape = facts?.dimensions ? `${facts.dimensions.width}×${facts.dimensions.height}` : facts?.aspect;
  const takeLabels = [takeShape, takeDuration].filter((label): label is string => label !== undefined);
  const model =
    (state?.app.manifest?.models ?? []).find(
      (m) => m.id === (productionModel(state, prodId, "video") ?? state?.app.routing.defaults["video"]),
    ) ??
    (state?.app.manifest?.models ?? []).find((m) => m.capability === "video" && m.upscale === undefined) ??
    null;

  useEffect(
    () =>
      subscribeBenchSubjectOpened((event) => {
        const pending = pendingGenerator.current;
        if (
          pending === null ||
          pending.ownerKey !== currentOwnerKey.current ||
          event.requestId !== pending.requestId ||
          event.worldId !== worldId
        ) {
          return;
        }
        pendingGenerator.current = null;
        setGeneratorPending(false);
        if (event.sessionId === null) {
          setGeneratorError({ ownerKey: pending.ownerKey, shotId: pending.shotId, reason: event.reason ?? "The generator session could not be prepared." });
          return;
        }
        setGeneratorError(null);
        void navigate(`/w/${worldId}/artifacts/bench/${event.sessionId}`);
      }),
    [navigate, worldId],
  );
  useEffect(() => {
    const pending = pendingGenerator.current;
    if (connection === "open" || pending === null) return;
    pendingGenerator.current = null;
    setGeneratorPending(false);
    setGeneratorError({ ownerKey: pending.ownerKey, shotId: pending.shotId, reason: "Connection lost. Try again." });
  }, [connection]);
  useEffect(() => {
    const pending = pendingGenerator.current;
    if (pending === null || pending.ownerKey === ownerKey) return;
    pendingGenerator.current = null;
    setGeneratorPending(false);
    setGeneratorError(null);
  }, [ownerKey]);
  /** A shot's session, or its board's when `board` names the board's shots: one clip for them all. */
  const openGenerator = (targetShotId: string, board?: readonly string[]) => {
    if (!worldId || !prodId || pendingGenerator.current !== null) return;
    const targetScene = production?.scenes.find((candidate) => orderedShots(candidate).some((candidate) => candidate.id === targetShotId));
    if (targetScene === undefined) return;
    const requestId = sendBenchOpenSubject({
      worldId,
      productionId: prodId,
      sceneId: targetScene.id,
      subject: board !== undefined && board.length > 1 ? { kind: "board", memberShotIds: [...board] as never } : { kind: "shot", shotId: targetShotId },
    });
    if (requestId === null) {
      setGeneratorError({ ownerKey, shotId: targetShotId, reason: "Not connected. Try again." });
      return;
    }
    pendingGenerator.current = { requestId, ownerKey, shotId: targetShotId };
    setGeneratorPending(true);
    setGeneratorError(null);
  };

  /*
   * Which lens the workspace opens on (turn 102). Takes are the thing here: once something has
   * been generated you are assessing rather than writing, so the takes themselves are the front
   * and the three-column bench — composer, parameters, model picker — is layer three behind
   * Advanced. Deep-linkable, so somebody who wants the bench can live in it.
   */
  const benchLens = searchParams.get("view") === "bench";

  if (contactLens) {
    return (
      <ContactSheet
        world={world}
        production={production}
        worldSlug={world?.meta.slug}
        worldId={worldId}
        prodId={prodId}
        onShotLens={() => setSearchParams({}, { replace: true })}
      />
    );
  }
  if (!benchLens) {
    if (searchParams.get("view") === "review" && production && world) {
      const targets = filmReviewTargets(production);
      const target = targets.get(searchParams.get("take") ?? "");
      if (target && target.scene.id === searchParams.get("scene") && target.shot.id === searchParams.get("shot")) {
        return <ShotReviewDesk world={world} production={production} target={target} targets={targets} />;
      }
    }
    return (
      <TakesView
        key={`${worldId}/${prodId}?${searchParams}`}
        worldId={worldId}
        prodId={prodId}
        askedFor={searchParams.get("shot")}
        requestedScene={searchParams.get("scene")}
        requestedTake={searchParams.get("take")}
        generating={generatorPending}
        generatorError={generatorError?.ownerKey === ownerKey ? generatorError : null}
        onGenerate={openGenerator}
        onContact={(shotId) =>
          setSearchParams(shotId ? { view: "stills", shot: shotId } : { view: "stills" }, { replace: true })
        }
      />
    );
  }

  /*
   * Bench-only derivations live below the lens branch (review 2026-08-22): the previous frame,
   * the frame route, the boundary still and the cited sheets are the bench's furniture, and
   * computing them above the branch made every takes-view render pay for a bench nobody was
   * looking at. Plain consts, so they may sit under the returns; the hooks stay above.
   */
  const prevShot = (() => {
    if (!found || !shot) return null;
    const ordered = orderedShots(found);
    const i = ordered.findIndex((s) => s.id === shot.id);
    return i > 0 ? ordered[i - 1]! : null;
  })();
  const prevAccepted =
    prevShot && production
      ? production.takes.find((t) => t.id === acceptedTakeId(production, prevShot.id))
      : null;
  const prevFrame = prevAccepted && production ? takeMediaPath(production, prevAccepted) : null;
  // Strict frame behaviour is promised exactly where the route supports and receives it (issue
  // 154): the model's first-frame route, and the shot's durable boundary still. Anything less is
  // steering, and the copy says so instead of promising what the dispatch cannot send.
  const frameRoute = model ? frameDispatchFor(model, 1) : null;
  const boundaryFrame = (() => {
    if (!shot || !production || !world) return null;
    const id = production.selections[shot.id]?.startFrameArtifactId ?? null;
    return id !== null ? (world.artifacts.find((a) => a.id === id) ?? null) : null;
  })();

  /*
   * The shot's checks before it is made (design turns 287 and 288b), read from its own words, the
   * film's look and its board for the production's video route. Hard items hold the press until
   * they are fixed or passed over with Open anyway.
   */
  const shotBoard = shot && found && production && world ? shotBoardOf({ world, production, scene: found, shotId: shot.id, model }) : null;
  const shotNumber = (id: string) => shotNumberOf(production, id) ?? 0;
  const shotChecks = shot && found && production && world ? shotBeforeChecks({ world, production, scene: found, shot, model }) : [];
  const held = beforeShotCount(shotChecks).hardToFix;
  // Fix hands Arke the item as the person would say it, in the composer for them to send.
  const fixWithArke = (item: BeforeShotCheck) => {
    const surface = global?.forPage();
    if (!global || !surface || !shot) return;
    global.setValue(surface.key, "draft", `Before shot ${shotNumber(shot.id)}, "${shot.title}", is made: ${BEFORE_SHOT_NAMES[item.id].toLowerCase()} — ${item.says}. ${FIX_ASKS[item.id]} Propose the change; don't make anything.`);
    global.open(surface);
  };

  const citedSheets = (() => {
    if (!shot || !world) return [];
    const mentions = [...shot.description.matchAll(/@([A-Za-z0-9-]+)/g)].map((m) => m[1]!.toLowerCase());
    return world.sheets
      .filter((s) => s.type === "character")
      .filter((s) => mentions.some((m) => s.id.includes(m) || s.name.toLowerCase().includes(m)))
      .slice(0, 2);
  })();

  return (
    <div className="fy-gen" data-screen="generate-workspace">
      <div className="fy-gen__left">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="fy-seg">
            <span className="fy-seg__item fy-seg__item--active">Shot</span>
            <button
              type="button"
              className="fy-seg__item"
              onClick={() => setSearchParams({ view: "stills" }, { replace: true })}
            >
              Contact sheet
            </button>
          </span>
          <Select label="Shot" wrapClassName="fy-gen__shot"
            value={shotId ?? ""}
            disabled={generatorPending}
            onChange={(e) => {
              setSelectedShotId(e.target.value);
              setSelectedTakeId(null);
            }}
            style={{
              flex: 1,
              minWidth: 0,
              font: "500 12px var(--font-sans)",
              padding: "6px 8px",
              borderRadius: 8,
              border: "1px solid var(--border)",
              background: "var(--background)",
              color: "inherit",
            }}
          >
            {/* Each shot by its number in its scene, under its scene: ids are not numbers (0.5.141). */}
            {(production?.scenes ?? []).map((scene) => {
              const options = orderedShots(scene).map((s) => (
                <option key={s.id} value={s.id}>
                  {shotLabel(production, s.id)} · {s.title}
                </option>
              ));
              return (production?.scenes.length ?? 0) > 1
                ? <optgroup key={scene.id} label={`Scene ${scene.number} · ${scene.title}`}>{options}</optgroup>
                : options;
            })}
          </Select>
        </div>
        <div className="fy-gen__label">
          References <span className="fy-mono">sent with every take</span>
        </div>
        <div className="fy-refstrip">
          <div className="fy-refstrip__wide">
            <Portrait
              worldSlug={slug}
              path={scene?.board ? `productions/${production!.meta.id}/${scene.board.image}` : ""}
              label={shot ? `${shotLabel(production, shot.id, "Shot")} frame` : "frame"}
              radius={0}
            />
          </div>
          {citedSheets.map((s) => (
            <div key={s.id} className="fy-refstrip__tile">
              <Portrait worldSlug={slug} path={sheetPortraitPath(s.id)} label={s.name} radius={0} />
            </div>
          ))}
          <button
            type="button"
            className="fy-refstrip__add"
            aria-label="Add reference"
            title="References ride from the kits"
            onClick={() => navigate(`/w/${worldId}/cast`)}
          >
            <Plus size={14} />{compact && <span>Add</span>}
          </button>
        </div>
        <div className="fy-mono" style={{ marginTop: 6 }}>
          {shot
            ? `${shotLabel(production, shot.id)}${citedSheets.length > 0 ? ` · ${citedSheets.map((s) => `${s.name} model sheet v${s.version}`).join(" · ")}` : ""}`
            : ""}
        </div>
        <div className="fy-gen__label" style={{ marginTop: 16 }}>
          Frames{" "}
          <span className="fy-mono">
            {frameRoute !== null
              ? "start travels on the first-frame route"
              : "steering only · no frame route on this model"}
          </span>
        </div>
        {world && production && (
          <div className="fy-worldlook-line">
            {/* Design turn 288b: the production's look and its preset, its choices as data. Before
                the look this line named only the free style, as "Production look". */}
            <span>
              {shot?.promptOverride
                ? "Shot prompt override"
                : production.meta.look
                ? `Production look · ${production.meta.look.preset ? LOOK_PRESET_NAMES[production.meta.look.preset] : "own"}`
                : production.meta.styleOverride?.trim()
                ? "Production style"
                : `World look · v${world.artDirection.version}`}
            </span>
            <small>
              {/* The style is never pasted into a shot's prompt; Arke reads it when it writes one
                  (SPEC-012 R-14). "carries as text" told a music video's owner otherwise (issue 3188). */}
              {shot?.promptOverride
                ? "edited by you · carries as text"
                : production.meta.look
                ? lookLine(production.meta.look)
                : `${production.meta.styleOverride?.trim() || "inherited"} · Arke writes it into shot prompts`}
            </small>
          </div>
        )}
        <div className="fy-framerow">
          {boundaryFrame ? (
            <div className="fy-frame">
              <Portrait
                worldSlug={slug}
                path={`artifacts/${boundaryFrame.file}`}
                label="Start frame"
                radius={0}
              />
              <span className="fy-frame__tag">
                START · BOUNDARY FRAME{frameRoute !== null ? "" : " (STEERS ONLY)"}
              </span>
            </div>
          ) : prevFrame ? (
            <div className="fy-frame">
              <Portrait worldSlug={slug} path={prevFrame} label="Start frame" radius={0} />
              <span className="fy-frame__tag">
                START · {shotLabel(production, prevShot!.id, "SHOT")}, LAST FRAME (PREVIEW)
              </span>
            </div>
          ) : (
            <div className="fy-frame fy-frame--empty">START · FROM THE BOARD</div>
          )}
          <div className="fy-frame fy-frame--empty">END · OPTIONAL</div>
        </div>
        <div className="fy-paramrow">
          {/* The production's delivery aspect (issue 389), never a hard-coded landscape. */}
          <span className="fy-param">{production ? productionAspect(production.meta) : "16:9"}</span>
          <span className="fy-param">720p</span>
          {shot && <span className="fy-param">{seconds(shot.durationSec)}</span>}
          {frameRoute !== null && boundaryFrame && (
            <span className="fy-param">opens on its boundary frame</span>
          )}
        </div>
        <div className="fy-gen__cta">
          {compact ? <button type="button" className="fy-gen__model-row" aria-haspopup="dialog" onClick={() => setModelsOpen(true)}>{model?.displayName ?? "Choose model"}<span aria-hidden="true">›</span></button> : model && (
            <span className="fy-modelchip">
              {model.displayName}
              <span className="fy-mono">{modelCapabilityCopy(model)}</span>
            </span>
          )}
        </div>
        {/* Design turn 292d: what the take was sent, where the scene's Score directs it. */}
        {shot && found && production && world ? (
          <ScoreSent world={world} production={production} scene={found} shot={shot} take={take ?? null} family={model?.family ?? ""}
            onOpenScore={(beat) => navigate(`/w/${worldId}/p/${prodId}/scenes/${found.id}?view=score${beat === null ? "" : `&beat=${beat}`}`)} />
        ) : null}
        {/* Design turn 288b: the count beside the press it holds. */}
        <div className="fy-gen__cta fy-gen__cta--press">
          <span className="fy-h1row__push" />
          <BeforeShotChecks items={shotChecks} onFix={global ? fixWithArke : undefined}
            onBoard={shotBoard && shotId !== null ? () => openGenerator(shotId, shotBoard.memberShotIds) : undefined}
            onAnyway={() => shotId !== null && openGenerator(shotId)} />
          <Button
            variant="primary"
            disabled={generatorPending || shotId === null || held > 0}
            onClick={() => shotId !== null && openGenerator(shotId)}
          >
            {generatorPending ? "Opening…" : held > 0 ? `Open generation session · ${held} to fix` : "Open generation session"}
          </Button>
          {generatorError?.ownerKey === ownerKey && generatorError.shotId === shotId && <span role="alert" className="fy-mono">{generatorError.reason}</span>}
          {downloadError?.mediaKey === mediaKey && <span role="alert" className="fy-mono">{downloadError.reason}</span>}
        </div>
      </div>
      {/* The wall and the strip are the bench's own (design 142a), not a second drawing of
          them: one black box that letterboxes rather than crops, the take's chips on the
          picture, the clip's transport inside it, and the verdict at the foot, right-aligned. */}
      <div className="fy-gen__center">
        {take ? (
          <>
            <div className="fy-bench__briefrow fy-gen__takeline">
              <span className="fy-bench__briefline">
                {[
                  model?.id === take.model ? model.displayName : take.model,
                  takeDuration,
                  take.completedAt ? `finished ${take.completedAt.slice(11, 16)}` : undefined,
                ]
                  .filter((part): part is string => part !== undefined)
                  .join(" · ")}
              </span>
              <span className="fy-gen__decision">
                <span className={`fy-dot fy-dot--${decisionTone(decisions[take.id])}`} />
                <span className="fy-mono">{decisions[take.id] ?? "pending"}</span>
              </span>
            </div>
            {(take.provenance.propStates ?? []).length === 0 ? null : (
              // The five fields frozen at dispatch (design turn 105; issue 536), named rather
              // than by id — what this take was made with, not what the shot says now.
              <div className="fy-bench__briefrow">
                <span className="fy-gen__provenance fy-mono" data-testid="take-prop-provenance">
                  {take.provenance.propStates!
                    .map((entry) => {
                      const prop = world?.props.find((candidate) => candidate.id === entry.propId);
                      const state = prop?.states.find((candidate) => candidate.id === entry.stateId);
                      return `prop: ${prop?.name ?? entry.propId} · state: ${state?.name ?? entry.stateId ?? "unresolved"} · ref: ${entry.referenceId ?? "none"} · resolved: ${entry.resolutionSource} · override: ${entry.overrideSource ?? "none"}`;
                    })
                    .join("  ")}
                </span>
              </div>
            )}
            <div className="fy-bench__media">
              {phone && <button type="button" className="fy-gen__take-menu" aria-label="Take actions" aria-haspopup="dialog" onClick={() => setTakeMenu(true)}><More size={20} /></button>}
              {view !== null && slug ? (
                view.isVideo ? (
                  <BenchPlayer
                    key={mediaKey}
                    src={mediaUrl(slug, view.sourcePath)}
                    poster={mediaUrl(slug, view.posterPath)}
                    segment={take.segment}
                    onMetadata={observeMedia}
                  />
                ) : (
                  // Portrait, not a bare <img>: a recorded file that is missing reads as a
                  // labelled frame, never the browser's broken-image glyph.
                  <Portrait key={mediaKey} worldSlug={slug} path={view.sourcePath} label={`Take ${takes.indexOf(take) + 1}`} radius={0} onDimensionsChange={observeMedia} />
                )
              ) : null}
              <div className="fy-bench__overlaychips">
                <span className="fy-bench__overlaychip fy-bench__overlaychip--name">{`TAKE ${takes.indexOf(take) + 1}`}</span>
                {takeLabels.length > 0 && (
                  <span className="fy-bench__overlaychip">
                    {takeLabels.join(" · ")}
                  </span>
                )}
              </div>
            </div>
            <div className="fy-bench__wallactions">
              <span style={{ flex: 1 }} />
              {/* Design turn 288c: the take's checks beside its verdicts. */}
              {worldId && production && <TakeChecks worldId={worldId} production={production} take={take} {...(world ? { kits: world } : {})} />}
              <Button
                variant="outline"
                disabled={
                  Object.keys(take.provenance.sheets).length === 0 || decisions[take.id] === "rejected"
                }
                onClick={() => setReject(take)}
              >
                Reject · cite the sheet
              </Button>
              <Button
                variant="primary"
                disabled={!shotId || decisions[take.id] === "accepted"}
                onClick={() => worldId && prodId && shotId && acceptTake(worldId, prodId, take.id, shotId)}
              >
                Accept take
              </Button>
            </div>
          </>
        ) : (
          <div className="fy-bench__empty fy-gen__empty">
            <EmptyState
              title="No takes for this shot yet"
              hint="Dispatch sends the shot out; takes land here for review."
            />
          </div>
        )}
      </div>
      <div className="fy-bench__strip fy-gen__strip">
        {takes.map((t, i) => {
          const tileView = production ? takeMediaView(production, t) : null;
          return (
            <button
              key={t.id}
              type="button"
              className="fy-bench__take"
              aria-current={take?.id === t.id}
              aria-label={`Take ${i + 1} · ${decisions[t.id] ?? "pending"}`}
              title={decisions[t.id] ?? "pending"}
              onClick={() => setSelectedTakeId(t.id)}
            >
              <span className="fy-bench__taken">{i + 1}</span>
              <span className="fy-bench__takeframe">
                <Portrait worldSlug={slug} path={tileView?.posterPath ?? ""} label={`take ${i + 1}`} radius={0} />
                {tileView?.isVideo && (
                  <span className="fy-bench__takeplay" aria-hidden="true">
                    <span>
                      <PlaySolid size={9} />
                    </span>
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      {phone && <footer className="fy-gen__phone-foot">
        <Button variant="outline" disabled={!take || !shotId || take.id === accepted} onClick={() => worldId && prodId && take && shotId && acceptTake(worldId, prodId, take.id, shotId)}>Accept{take ? ' take '+(takes.indexOf(take)+1) : ' take'}</Button>
        <Button variant="primary" disabled={generatorPending || !shotId} onClick={() => shotId && openGenerator(shotId)}>{generatorPending ? "Opening…" : "Generate"}</Button>
      </footer>}
      {phone && <button type="button" className="fy-gen__arke" aria-haspopup="dialog" onClick={() => { if (global) global.open(); else { setBenchArkeSeen(true); setBenchArke(true); } }}><Sparkle size={16} />Arke</button>}
      {(benchArkeSeen || global) && <PageSheet open={phone && benchArke && !global} keepMounted onClose={() => setBenchArke(false)} title="Arke" className="fy-scene-dock">
        <ProductionConversation worldId={worldId} productionId={prodId} entry={{kind:"generate",productionId:prodId ?? "",...(scene ? {sceneId:scene.id,...(shot ? {shotId:shot.id} : {})} : {})}} subject={shot && scene ? {kind:"shot",sceneId:scene.id,shotId:shot.id} : scene ? {kind:"scene",sceneId:scene.id} : undefined} dock={{onPutAway:()=>setBenchArke(false),title:"Arke · Generate",subject:shot?.title ?? "This production"}} emptyLine="Say what to change in this shot." placeholder="Say what to change" pointsEmpty="Nothing understood yet." />
      </PageSheet>}
      {reject && world && prodId && <RejectTakeChoice key={reject.id} world={world} productionId={prodId} take={reject} number={takes.indexOf(reject)+1} shotId={shotId ?? undefined} onClose={() => setReject(null)} />}
      <PageSheet open={modelsOpen} onClose={() => setModelsOpen(false)} title="Generation model"><ModelsCard state={state} capabilities={["video"]} choices={production?.meta.models} scopeWord="this production" onChange={(capability,id) => { if(worldId && prodId) setProductionModel(worldId,prodId,capability,id); }} /></PageSheet>
      <PageSheet open={takeMenu} onClose={() => setTakeMenu(false)} title={take ? 'Take '+(takes.indexOf(take)+1) : "Take actions"}><div className="fy-scene-menu">
        <button type="button" disabled={!take || !Object.keys(take.provenance.sheets).length} onClick={() => {setTakeMenu(false);setReject(take);}}>Reject</button>
        <button type="button" disabled={!view || !slug} onClick={() => {setDownloadError(null);if(view) void downloadMedia(slug, view.sourcePath, shot?.title, "take").then(outcome => {if(!outcome.ok && !outcome.cancelled) setDownloadError({ mediaKey, reason: outcome.reason });});setTakeMenu(false);}}>Download</button>
        <button type="button" onClick={() => {setTakeMenu(false);void navigate('/w/'+worldId+'/p/'+prodId+'/cut');}}>Open in the Cut</button>
      </div></PageSheet>
    </div>
  );
}

/**
 * One pass, said as the dispatch it is: route, what rides, length, price.
 *
 * Module-level and pure, so the line can be read back in a test rather than re-spelled there —
 * a second copy of this format would be a second answer to what the dispatch is.
 */
export function passRow(pass: CompiledPass): string {
  const route =
    pass.route.kind === "frame"
      ? "first-frame route"
      : pass.route.kind === "reference"
        ? `reference route · refs ×${pass.references.length} · ${carriedSubjects(pass.references)}`
        : "text route";
  const length = pass.askedSec !== undefined ? ` · ${seconds(pass.askedSec)}` : "";
  return `${route}${length} · ${usd(pass.estimatedMicroUsd)}`;
}

// ---- Stills contact sheet --------------------------------------------------

/**
 * Generate's second lens (design 55a): the frame/still takes as a set, decided one at a time.
 * This was a rail destination of its own; a take is decided where it was made, so the contact
 * sheet now lives inside the workspace and the seg is the way between the lenses.
 */
function ContactSheet({
  world,
  production,
  worldSlug,
  worldId,
  prodId,
  onShotLens,
}: {
  world: ReturnType<typeof useProduction>["world"];
  production: ReturnType<typeof useProduction>["production"];
  worldSlug: string | undefined;
  worldId: string | undefined;
  prodId: string | undefined;
  onShotLens: () => void;
}) {
  const [reject, setReject] = useState<Take | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const models = useStoreSelector((store) => store.state?.app.manifest?.models);
  const stills = useMemo(
    () => production?.takes.filter((t) => t.kind === "frame" || t.kind === "still") ?? [],
    [production],
  );
  const preview = stills.find((take) => take.id === previewId);
  const previewMedia = preview && production ? takeMediaView(production, preview) : null;
  const historyByTake = useMemo(() => {
    const history = new Map<string, NonNullable<typeof production>["reviews"]>();
    for (const review of production?.reviews ?? []) {
      const previous = history.get(review.takeId);
      if (previous) previous.push(review);
      else history.set(review.takeId, [review]);
    }
    return history;
  }, [production?.reviews]);
  return (
    <div className="fy-prodmain fy-prodmain--wide" data-screen="stills-contact-sheet">
      <div className="fy-h1row">
        <span className="fy-seg">
          <button type="button" className="fy-seg__item" onClick={onShotLens}>
            Shot
          </button>
          <span className="fy-seg__item fy-seg__item--active">Contact sheet</span>
        </span>
        <span className="fy-h1row__meta">
          {stills.length} frame{stills.length === 1 ? "" : "s"}
        </span>
      </div>
      {stills.length === 0 ? (
        <EmptyState title="No stills yet" />
      ) : (
        <div className="fy-contact-grid">
          {stills.map((take) => {
            const sourceBoard = take.boardSheetParent === true;
            const shotId = sourceBoard ? undefined : take.coversShots[0];
            const shot = shotById(production, shotId);
            const title = sourceBoard ? `Board source · ${take.coversShots.length} shots` : shot?.title ?? "Unassigned frame";
            const history = historyByTake.get(take.id) ?? [];
            const selection = shot && production?.selections[shot.id];
            const filed = world && artifactById(world.artifacts, selection?.startFrameArtifactId);
            const current = selection?.startFrameArtifactId != null
              ? filed?.kind === "image" && !filed.retiredAt && filed.links.includes(take.id)
              : (selection?.startFrameTakeId ?? selection?.acceptedTakeId) === take.id;
            return (
              <div key={take.id} className="fy-shotcard" data-take-id={take.id}>
                <button type="button" className="fy-shotcard__frame" aria-label={`View ${title}`} aria-haspopup="dialog"
                  disabled={!take.media} onClick={() => setPreviewId(take.id)}>
                  <Portrait
                    worldSlug={worldSlug}
                    path={takeMediaPath(production!, take) ?? ""}
                    loading="lazy"
                    label={title}
                    radius={0}
                  />
                </button>
                <div className="fy-shotcard__body">
                  <div className="fy-shotcard__head">
                    {!sourceBoard && <span className="fy-shotcard__num">{shot?.number ?? shotId?.replace("sh_", "") ?? "—"}</span>}
                    <span className="fy-shotcard__title" title={take.media ?? take.id}>{title}</span>
                  </div>
                  <span className="fy-mono">
                    {models?.find((model) => model.id === take.model)?.displayName ?? take.model}
                    {take.panel && " · board panel"}
                  </span>
                  {history.length > 0 && <details className="fy-contact-history">
                    <summary>Review history · {history.length}</summary>
                    <ol>{history.map((review, index) => <li key={index}>
                      {review.decision === "accept" ? "Accepted" : "Rejected"} · {review.by} · <time dateTime={review.ts}>{shortDateTime(review.ts)}</time>
                      {review.citation?.note && ` · ${review.citation.note}`}
                    </li>)}</ol>
                  </details>}
                  <div className="fy-shotcard__spacer" />
                  {!sourceBoard && <div className="fy-shotcard__actions">
                    <Button
                      variant={current ? "primary" : "ghost"}
                      disabled={!shot || !take.media || current}
                      onClick={() => {
                        // Accept = decision + selection in one commit (SPEC-013 R-9).
                        if (worldId && prodId && shotId) acceptTake(worldId, prodId, take.id, shotId);
                      }}
                    >
                      {current ? "Current frame" : "Use frame"}
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={Object.keys(take.provenance.sheets).length === 0}
                      onClick={() => setReject(take)}
                    >
                      Reject
                    </Button>
                  </div>}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {preview && previewMedia && worldSlug && <PageSheet open title={preview.boardSheetParent ? "Board source" : "Frame preview"} onClose={() => setPreviewId(null)}>
        <img className="fy-contact-preview" alt={preview.boardSheetParent ? "Source board mosaic" : "Shot frame"} src={mediaUrl(worldSlug, previewMedia.sourcePath)} />
      </PageSheet>}
      {reject && world && prodId && <RejectTakeChoice key={reject.id} world={world} productionId={prodId} take={reject} number={stills.indexOf(reject)+1} shotId={reject.coversShots[0]} onClose={() => setReject(null)} />}
    </div>
  );
}
