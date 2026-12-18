import { ProductionSpend } from "../components/production-spend.js";
import { isRemoteSession } from "../lib/remote-session.js";
import { useStoreSelector } from "../lib/store.js";
import { reportItems } from "./selection-reports.js";
import {
  beatPictureShotId,
  orderedShots,
  productionAspect,
  productionShape,
  resolvedAuthoredDuration,
  STANDARD_ASPECTS,
  storyProgressDay,
  targetWords,
  takeCostCopy,
  type ModelChoices,
  type ProductionLook,
  publishedChapterTitle,
  chapterCalled,
  chapterNumber,
} from "@arke-studio/contracts";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { Composer } from "../components/composer.js";
import { EmptyState, Screen } from "../components/layout.js";
import { Portrait } from "../components/portrait.js";
import { Button } from "../components/ui.js";
import { PageSheet } from "../components/page-sheet.js";
import { ChevronRight, More } from "../components/icons.js";
import { DramaEpisodesScreen } from "./drama-episodes.js";
import { MusicAlbumScreen } from "./music-album.js";
import { ComicDashboard } from "./comic-dashboard.js";
import { useCompact } from "../lib/media-query.js";
import { productionPlate } from "../lib/production-plate.js";
import { ModelsCard, PRODUCTION_MODEL_CAPABILITIES } from "../components/models-card.js";
import { ProductionLookCard } from "./production-look.js";
import { seconds } from "../lib/format.js";
import { wantsSong } from "../lib/song.js";
import { acceptedTakeId, isDayOne, shotLabel, takeDecisions, useProduction } from "../lib/selectors.js";
import { filmReviewQuery, filmReviewTargets } from "../lib/film-review.js";
import {
  attachHostFiles,
  attachHostText,
  hostCanAttach,
  setProductionAspect,
  setProductionClips,
  setProductionModel,
  uploadArtifacts,
  useStore,
} from "../lib/store.js";
import { decisionTone, takeMediaPath } from "../lib/take-presentation.js";
import { DevelopmentWorkspace } from "./development.js";
import { shotHasFrame } from "./scene-workspace/boards.js";
import { ChapterOutlineRow, ChapterPlan, useNewScene, useSharedNewScene } from "./production-story.js";

// ---- Dashboard (11a; day-one variant from 33a) -----------------------------

/**
 * The production's front page (design turn 93).
 *
 * An episodic production's is its season: turn 91 settled that a production is exactly one
 * season, so the production's address and the season's are the same address, and keeping them
 * apart is what let one screen say "nothing written yet" while the other said "3 written". Every
 * other medium keeps the dashboard, which has no season to be.
 *
 * The branch is a component boundary rather than an early return — returning before the
 * dashboard's own hooks breaks the Rules of Hooks the moment a production's shape settles after
 * first render, which is what happens on every cold open.
 */
export function ProductionHomeScreen() {
  const { worldId, prodId } = useParams();
  const { production } = useProduction(worldId, prodId);
  if (production && productionShape(production.meta).isEpisodic) return <DevelopmentWorkspace />;
  if (production && productionShape(production.meta).isAudioDrama) return <DramaEpisodesScreen />;
  if (production && productionShape(production.meta).isMusic) return <MusicAlbumScreen />;
  if (production && productionShape(production.meta).hasPages) return <ComicDashboard />;
  return <ProductionDashboardScreen />;
}

/**
 * The story's ⋯ (SPEC-057 R-4). Adapt… opens Tell a story's step two holding this book, as an
 * audio drama: the one adaptation made from step two. A film or a micro drama adapts the book from
 * its own setup, which offers the same story under Adapt from.
 */
function StoryMore({ onAdapt, chapters, onReport }: {
  onAdapt: () => void;
  chapters: { id: string; title: string }[];
  onReport: (id: string) => void;
}) {
  const catalogue = useStoreSelector(state => state.state?.app.extensions);
  const reports = typeof window !== "undefined" && window.arke?.extensions && !isRemoteSession() &&
    reportItems(catalogue, "production").length > 0;
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: Event) => { if (box.current !== null && !box.current.contains(event.target as Node)) setOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [open]);
  return (
    <span ref={box} className="fy-story-more">
      <button type="button" className="fy-story-more__btn" aria-label="More" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <More size={16} />
      </button>
      {open && (
        <div className="fy-story-more__menu" role="menu" aria-label="More">
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onAdapt(); }}>Adapt…</button>
          {reports && chapters.length > 0 && <label>Chapter reports
            <select aria-label="Choose chapter for reports" defaultValue="" onChange={event => {
              setOpen(false);
              onReport(event.currentTarget.value);
            }}>
              <option disabled value="">Choose chapter…</option>
              {chapters.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </label>}
        </div>
      )}
    </span>
  );
}

export function ProductionDashboardScreen() {
  const { worldId, prodId } = useParams();
  const { world, production } = useProduction(worldId, prodId);
  const navigate = useNavigate();
  const newScene = useSharedNewScene(worldId, prodId);
  const compact = useCompact();
  const resumeHeading = compact ? "Here’s where you left off." : "Here's where you left off.";
  const [today, setToday] = useState(() => storyProgressDay(new Date()));
  useEffect(() => {
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const timer = setTimeout(() => setToday(storyProgressDay(new Date())), midnight.getTime() - now.getTime() + 100);
    return () => clearTimeout(timer);
  }, [today]);
  if (!world || !production) {
    return (
      <Screen id="production-dashboard">
        <EmptyState title="Opening production…" />
      </Screen>
    );
  }
  // The dashboard resumes the format's unit of work (design 54a). For story that is the
  // chapter, and nothing here mentions shots, takes, clips or dispatch.
  if (productionShape(production.meta).hasChapters) {
    const chapters = production.chapters.filter((c) => !c.retired);
    const drafted = chapters.filter((c) => (c.words ?? 0) > 0);
    const totalWords = chapters.reduce((sum, c) => sum + (c.words ?? 0), 0);
    const inHand = chapters.find((c) => !c.words) ?? chapters.at(-1) ?? null;
    const inHandNumber = inHand === null ? null : chapterNumber(production.chapters, inHand);
    const target = targetWords(production.story?.targetLength, chapters.length);
    const progress = production.progress;
    const wordsToday = progress && "unreadable" in progress ? null : progress?.days[today] ?? 0;
    const inHandIdx = inHand ? chapters.indexOf(inHand) : -1;
    // The design shows the neighbourhood of the chapter in hand, not the whole book —
    // the chapter tree is one click away for that.
    const windowStart =
      inHandIdx >= 0
        ? Math.max(0, Math.min(inHandIdx - 1, chapters.length - 4))
        : Math.max(0, chapters.length - 4);
    const nearby = chapters.slice(windowStart, windowStart + 4).filter((chapter) => chapter !== inHand);
    return (
      <div className="fy-prodmain" data-screen="production-dashboard">
        <div className="fy-h1row">
          <h1 className="fy-h1">{chapters.length === 0 ? "Day one." : totalWords === 0 ? production.meta.title : resumeHeading}</h1>
          <span className="fy-h1row__meta">
            {chapters.length === 0
              ? ""
              : totalWords === 0
                ? `${chapters.length} chapter${chapters.length === 1 ? "" : "s"} planned${target === null ? "" : ` · ${target.toLocaleString()} words to write`}`
                : `${drafted.length} chapter${drafted.length === 1 ? "" : "s"} drafted${
                  inHand ? ` · ${chapterCalled(production.chapters, inHand)} in hand` : ""
                } · ${totalWords.toLocaleString()} words`}
          </span>
          {/* Adapt… (SPEC-057 R-4): a book with chapters is something to make a drama from. */}
          {chapters.length > 0 && (
            <StoryMore chapters={drafted}
              onReport={id => navigate(`/w/${worldId}/p/${prodId}/story/chapters/${encodeURIComponent(id)}?view=manuscript&reports`)}
              onAdapt={() => navigate(`/w/${worldId}/productions/new`, { state: { adapt: { productionId: production.meta.id } } })} />
          )}
        </div>
        {totalWords > 0 && <div className="fy-h1row__meta">
          {wordsToday === null ? "Words today unavailable" : `${wordsToday.toLocaleString()} words today`}
          {` · ${totalWords.toLocaleString()}${target === null ? "" : ` / ${target.toLocaleString()}`} words in the book`}
        </div>}
        <div className="fy-threadcard fy-threadcard--inhand" style={{ flex: "none" }}>
          {chapters.length === 0 && <img className="fy-threadcard__plate" src={productionPlate(production.meta)} alt="" />}
          <div className="fy-threadcard__head">
            <span className="fy-threadcard__label">
              {chapters.length === 0
                ? "START HERE"
                : inHand
                  ? `${totalWords === 0 ? "START HERE" : "IN HAND"}${inHandNumber === null ? "" : ` · CHAPTER ${inHandNumber}`}`
                  : `ALL ${chapters.length} CHAPTERS DRAFTED`}
            </span>
          </div>
          <div className="fy-threadcard__title">
            {chapters.length === 0 ? "Find the story with Arke" : (inHand ? publishedChapterTitle(inHandNumber, inHand.title) : "Nothing waits on you")}
          </div>
          <div className="fy-threadcard__sub">
            {chapters.length === 0
              ? "Talk it through. The chapters follow."
              : inHand
                ? <ChapterPlan chapter={inHand} world={world} story={production.story} />
                : "Every chapter has words. The overview steers whatever comes next."}
          </div>
          <div className="fy-threadcard__actions">
            <Button variant="primary" onClick={() => navigate(inHand ? `/w/${worldId}/p/${prodId}/story/chapters/${encodeURIComponent(inHand.id)}` : `/w/${worldId}/p/${prodId}/story`)}>
              {/* The chapter in hand is the first with no words, so it is continued only once it has some. */}
              {inHand ? (inHand.words ?? 0) > 0 ? "Continue chapter" : "Open chapter" : chapters.length === 0 ? "Develop with Arke" : "Open Production Chat"}
            </Button>
          </div>
        </div>
        {nearby.length > 0 && (
          <div>
            <div className="fy-listhead">
              Chapters
              <button
                type="button"
                className="fy-linkbtn"
                onClick={() => navigate(`/w/${worldId}/p/${prodId}/story/chapters`)}
              >
                All {chapters.length} chapter{chapters.length === 1 ? "" : "s"}
              </button>
            </div>
            {nearby.map((c) => <ChapterOutlineRow key={c.id} chapter={c} number={chapterNumber(production.chapters, c)} world={world} story={production.story} inHand={c === inHand}
              onOpen={() => navigate(`/w/${worldId}/p/${prodId}/story/chapters/${encodeURIComponent(c.id)}`)} />)}
          </div>
        )}
        <ProductionSpend production={production} />
      </div>
    );
  }
  const dayOne = isDayOne(production);
  const songCard = wantsSong(production) ? <SongCard onChoose={() => navigate(`/w/${worldId}/p/${prodId}/cut?library=audio`)} /> : null;
  const decisions = takeDecisions(production);
  // A visual novel's work is its pictures: a clip left from when it was an interactive movie is
  // no picture, and accepting one would cover nothing, so the lists leave clips out (codex round 14).
  const beats = productionShape(production.meta).playsAsBeats;
  // Nor is a picture made for a shot that now keeps the one before: the story shows the kept
  // picture there, so accepting it would put nothing in the story (codex round 17).
  const retained = new Set(beats
    ? production.scenes.flatMap((scene) => orderedShots(scene).flatMap((shot, _, sceneShots) => (beatPictureShotId(sceneShots, shot.id) === shot.id ? [] : [shot.id])))
    : []);
  const placed = production.scenes.flatMap((scene) => orderedShots(scene).map((shot, _, sceneShots) => ({ scene, shot, sceneShots })));
  const sceneForTake = beats ? null : filmReviewTargets(production);
  const takes = beats
    // Nor a board sheet's composite: no shot can select it; its panel crops are the pictures.
    ? production.takes.filter((t) => (t.kind === "frame" || t.kind === "still") && t.boardSheetParent !== true && !t.coversShots.some((shotId) => retained.has(shotId)))
    : production.takes.filter((take) => sceneForTake?.has(take.id));
  const pending = takes.filter((t) => decisions[t.id] === "pending");
  const shots = production.scenes.flatMap((s) => orderedShots(s));
  // Scenes with no shots in them (issue 3218): nothing can be made until the shots are written, so
  // the lead card points at Develop. A film adapted from a 29-scene book, with no script and no
  // shots, opened on Make the first clip.
  const unwritten = takes.length === 0 && shots.length === 0;
  // A visual novel's shot is a picture, not a clip (turn 174): it is covered when the picture its
  // beat shows is there — a filed frame or an accepted still, the one before where it keeps that
  // one — as the Beats view and the export read it (codex round 11).
  const covered = ({ shot, sceneShots }: (typeof placed)[number]) =>
    beats ? shotHasFrame(production, world.artifacts, beatPictureShotId(sceneShots, shot.id)) : Boolean(acceptedTakeId(production, shot.id));
  const acceptedShots = placed.filter(covered).length;
  const nextGap = placed.find((entry) => !covered(entry));
  // A visual novel's takes are reviewed in the stills lens, which is pictures only: the default
  // lens would show the clips these lists leave out (codex round 15).
  const generatePath = (take?: (typeof takes)[number]) => {
    const path = `/w/${worldId}/p/${prodId}/generate`;
    const shotId = take?.coversShots[0];
    if (beats) return `${path}?view=stills${shotId ? `&shot=${encodeURIComponent(shotId)}` : ""}`;
    const target = take && sceneForTake?.get(take.id);
    return target ? path + filmReviewQuery(target) : path;
  };
  const latest = [...takes]
    .sort((a, b) => (b.completedAt ?? b.dispatchedAt).localeCompare(a.completedAt ?? a.dispatchedAt))
    .slice(0, 4);
  const recentDecided = takes
    .filter((t) => decisions[t.id] !== "pending")
    .slice(-3)
    .reverse();

  return (
    <div className="fy-prodmain" data-screen="production-dashboard">
      {/* Day one is the production's own name and nothing else (turn 53b): the world it came from
          is on the rail, and saying so again here is the announcement that screen deliberately
          dropped. */}
      <div className="fy-h1row">
        <h1 className="fy-h1">{dayOne || takes.length === 0 ? production.meta.title : resumeHeading}</h1>
        {!dayOne && (
          <span className="fy-h1row__meta">
            {takes.length === 0
              ? `${shots.length} ${beats ? "beat" : "shot"}${shots.length === 1 ? "" : "s"}`
              : `${acceptedShots} of ${shots.length} ${beats ? "pictures ready" : "shots covered"} · ${pending.length} need you`}
          </span>
        )}
      </div>
      {dayOne ? (
        <>
          <DayOne
            worldId={worldId!}
            prodId={prodId!}
            onOpen={(path, opening) =>
              navigate(`/w/${worldId}/p/${prodId}${path}`, opening ? { state: { opening } } : {})
            }
            newScene={newScene}
          />
          {songCard}
          {/* Below the frame's content, not above it: 53b opens on the production's own name and
              a box to type in. Delivery postdates that drawing and is the app's own (issue 389),
              so it sits where it cannot interrupt the opening. */}
          <ProductionSetup production={production} worldId={worldId} prodId={prodId} />
          <ProductionSpend production={production} />
        </>
      ) : (
        <>
          <div className="fy-dashrow">
            {songCard}
            {unwritten && <NoShotsCard beats={beats} onOpen={() => navigate(`/w/${worldId}/p/${prodId}/story`)} />}
            {/* With nothing made, the next shot's card says it all: two cards offered the same press. */}
            {!unwritten && (takes.length > 0 || !nextGap) && <div className="fy-threadcard">
              <div className="fy-threadcard__head">
                <span className="fy-threadcard__label">
                  {pending.length > 0 ? `TO REVIEW · ${pending.length}` : takes.length > 0 ? "ALL REVIEWED" : "NOTHING MADE YET"}
                </span>
              </div>
              <div className="fy-threadcard__title">
                {pending.length > 0 ? `${pending.length} ${beats ? "picture" : "clip"}${pending.length === 1 ? "" : "s"} ready to look at` : takes.length > 0 ? "Nothing waits on you" : `Make the first ${beats ? "picture" : "clip"}`}
              </div>
              <div className="fy-threadcard__sub">
                {pending.length > 0
                  ? beats
                    ? "Accept puts the picture in the story; a rejection cites the sheet it drifted from."
                    : "Accept locks the clip into the cut; a rejection cites the sheet it drifted from."
                  : null}
              </div>
              <div className="fy-threadcard__actions">
                <Button variant="primary" onClick={() => navigate(generatePath(beats ? undefined : pending[0]))}>
                  {pending.length > 0 ? "Review" : beats ? "Make pictures" : "Make clips"}
                </Button>
              </div>
            </div>}
            {nextGap && (
              <div className="fy-nextcard">
                <div className="fy-nextcard__frame">
                  <Portrait
                    worldSlug={world.meta.slug}
                    path={
                      nextGap.scene.board
                        ? `productions/${production.meta.id}/${nextGap.scene.board.image}`
                        : (world.keyArt ?? "")
                    }
                    label={`${shotLabel(production, nextGap.shot.id, "Shot")}: frame`}
                    fallbackSrc={productionPlate(production.meta)}
                    radius={0}
                  />
                </div>
                <div className="fy-nextcard__body">
                  <div className="fy-nextcard__title">
                    {shotLabel(production, nextGap.shot.id, "Shot")} has no {beats ? "picture" : "clip"} yet
                    <span className="fy-dot fy-dot--warn" />
                  </div>
                  <div className="fy-nextcard__sub">
                    Scene {nextGap.scene.number} · {nextGap.shot.title} · {seconds(nextGap.shot.durationSec)}
                  </div>
                  <div className="fy-nextcard__actions">
                    {/* A picture is made on the scene's beats, not in the clip workflow. */}
                    {beats ? (
                      <Button {...(takes.length === 0 ? { variant: "primary" as const } : {})} onClick={() => navigate(`/w/${worldId}/p/${prodId}/scenes/${nextGap.scene.id}`)}>
                        Open the beats
                      </Button>
                    ) : (
                      <Button {...(takes.length === 0 ? { variant: "primary" as const } : {})} onClick={() => navigate(`${generatePath()}?shot=${encodeURIComponent(nextGap.shot.id)}`)}>
                        Make the clip
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
          {takes.length > 0 && <div>
            <div className="fy-listhead">
              <span className="fy-dashsection-label">{beats ? "Latest pictures" : "Latest clips"}</span>
              {/* The same keyboard rule as the chapter link: a destination is a button, not a span. */}
              <button
                type="button"
                className="fy-linkbtn"
                onClick={() => navigate(generatePath())}
              >
                All {takes.length} {beats ? "picture" : "take"}{takes.length === 1 ? "" : "s"}
              </button>
            </div>
            <div className="fy-cliprow">
              {latest.map((t) => (
                <div
                  key={t.id}
                  className="fy-clip"
                  role="link"
                  tabIndex={0}
                  aria-label={`Review ${t.coversShots.map((s) => shotLabel(production, s, beats ? "beat" : "shot")).join(", ") || t.id}`}
                  onKeyDown={event => { if (event.key === "Enter") navigate(generatePath(t)); }}
                  onClick={() => navigate(generatePath(t))}
                >
                  <div className="fy-clip__frame">
                    <Portrait
                      worldSlug={world.meta.slug}
                      path={takeMediaPath(production, t) ?? ""}
                      label={t.coversShots[0] ? shotLabel(production, t.coversShots[0], beats ? "beat" : "shot") : t.id}
                    />
                  </div>
                  <div className="fy-clip__meta">
                    <span className={`fy-dot fy-dot--${decisionTone(decisions[t.id])}`} />
                    <span
                      style={{
                        flex: 1,
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {t.coversShots.map((s) => shotLabel(production, s, beats ? "beat" : "shot")).join(", ")}
                    </span>
                    <span className="fy-mono">
                      {seconds(
                        t.coversShots.reduce(
                          (sum, id) => sum + resolvedAuthoredDuration(shots.find((s) => s.id === id) ?? {}),
                          0,
                        ),
                      )}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>}
          {/* The pending queue is stated once, in the card above, which links to where it is
              decided (design 55). Re-listing the same takes here was a second copy to keep true. */}
          {recentDecided.length > 0 && <div className="fy-dashrow">
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="fy-listhead"><span className="fy-dashsection-label">Activity</span></div>
              {recentDecided.map((t) => (
                <div key={t.id} className="fy-listrow">
                  <span className={`fy-dot fy-dot--${decisions[t.id] === "accepted" ? "ok" : "sketch"}`} />
                  <span className="fy-listrow__text">
                    {t.coversShots.map((s) => shotLabel(production, s, beats ? "beat" : "shot")).join(", ")} · {decisions[t.id]}
                  </span>
                  <span className="fy-mono">{takeCostCopy(t.cost)}</span>
                </div>
              ))}
            </div>
          </div>}
          <ProductionSpend production={production} scenesOnly />
          <ProductionSpend production={production} />
          <ProductionSetup production={production} worldId={worldId} prodId={prodId} />
        </>
      )}
    </div>
  );
}

/**
 * A music video with no song yet (issue 3088). The song is the clock every shot is pinned to, and
 * a new one opened on Make the first clip with nothing anywhere asking for it. The press lands in
 * the Cut's Library on Audio, where a sound file offers Use as the song.
 */
function SongCard({ onChoose }: { onChoose: () => void }) {
  return (
    <div className="fy-threadcard" data-testid="song-card">
      <div className="fy-threadcard__head">
        <span className="fy-threadcard__label">NO SONG YET</span>
      </div>
      <div className="fy-threadcard__title">Choose the song</div>
      <div className="fy-threadcard__actions">
        <Button variant="primary" onClick={onChoose}>Open the Library</Button>
      </div>
    </div>
  );
}

/** Scenes but no shots yet (issue 3218): the shots are written in Develop before anything is made. */
function NoShotsCard({ beats, onOpen }: { beats: boolean; onOpen: () => void }) {
  return (
    <div className="fy-threadcard" data-testid="no-shots-card">
      <div className="fy-threadcard__head">
        <span className="fy-threadcard__label">{beats ? "NO BEATS YET" : "NO SHOTS YET"}</span>
      </div>
      <div className="fy-threadcard__title">{beats ? "Write the beats" : "Write the shots"}</div>
      <div className="fy-threadcard__actions">
        <Button variant="primary" onClick={onOpen}>Open Develop</Button>
      </div>
    </div>
  );
}

function ProductionSetup({ production, worldId, prodId }: {
  production: { meta: { aspect?: string; models?: ModelChoices; clipsFrom?: "frames" | "references"; look?: ProductionLook }; scenes: readonly unknown[] };
  worldId: string | undefined;
  prodId: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  const { state } = useStore();
  const models = (["video", "image"] as const).map(capability => {
    const id = production.meta.models?.[capability] ?? state?.app.routing.defaults[capability];
    return state?.app.manifest?.models.find(model => model.id === id)?.displayName ?? id;
  }).filter(Boolean).join(" · ") || "Models";
  const controls = <><DeliveryAspect production={production} worldId={worldId} prodId={prodId} />
    {production.scenes.length > 0 && <ClipSource production={production} worldId={worldId} prodId={prodId} />}
    {/* Design turn 288a: the look sits after Clips and before Models, where a picture has shots. */}
    {production.scenes.length > 0 && <ProductionLookCard look={production.meta.look} worldId={worldId} prodId={prodId} />}
    <ProductionModels production={production} worldId={worldId} prodId={prodId} /></>;
  return <>
    <button className="fy-production-setup-row" type="button" aria-label="Delivery and models" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}><b>{productionAspect(production.meta)}</b><span>· {models}</span><ChevronRight size={16} /></button>
    <PageSheet open={open} title="Production settings" className="fy-production-settings-sheet" onClose={() => setOpen(false)}>{controls}</PageSheet>
  </>;
}

/**
 * The one editable delivery-profile field (issue 389): validated and normalized server-side,
 * refused per route at dispatch, and every planning surface reads it.
 */
/**
 * The production's own models (design turn 153): the same card it was set up with, changed here
 * after. It writes the field "Remember for this production" writes, and each row follows
 * Settings — not the world — until someone chooses.
 */
function ProductionModels({
  production,
  worldId,
  prodId,
}: {
  production: { meta: { models?: ModelChoices } };
  worldId: string | undefined;
  prodId: string | undefined;
}) {
  const { state } = useStore();
  if (worldId === undefined || prodId === undefined) return null;
  return (
    <ModelsCard
      state={state}
      capabilities={PRODUCTION_MODEL_CAPABILITIES}
      choices={production.meta.models}
      scopeWord="this production"
      onChange={(capability, modelId) => setProductionModel(worldId, prodId, capability, modelId)}
    />
  );
}

function DeliveryAspect({
  production,
  worldId,
  prodId,
}: {
  production: { meta: { aspect?: string } };
  worldId: string | undefined;
  prodId: string | undefined;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span className="fy-mono">Delivery</span>
      <select
        aria-label="Delivery aspect"
        value={productionAspect(production.meta)}
        onChange={(e) => worldId && prodId && setProductionAspect(worldId, prodId, e.target.value)}
        style={{
          font: "500 12px var(--font-sans)",
          padding: "4px 8px",
          borderRadius: 8,
          border: "1px solid var(--border)",
          background: "var(--background)",
          color: "inherit",
        }}
      >
        {STANDARD_ASPECTS.map((a) => (
          <option key={a} value={a}>
            {a}
          </option>
        ))}
      </select>
      {production.meta.aspect === undefined && <span className="fy-mono">default</span>}
    </div>
  );
}

/**
 * What every clip is made from (issue 3185): a start frame, or the cast, looks and place as
 * references with nothing opening on the shot before. A shot may differ on its own page.
 */
function ClipSource({
  production,
  worldId,
  prodId,
}: {
  production: { meta: { clipsFrom?: "frames" | "references" } };
  worldId: string | undefined;
  prodId: string | undefined;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span className="fy-mono">Clips</span>
      <select
        aria-label="Clips from"
        value={production.meta.clipsFrom ?? "frames"}
        onChange={(e) => worldId && prodId && setProductionClips(worldId, prodId, e.target.value === "references" ? "references" : "frames")}
        style={{
          font: "500 12px var(--font-sans)",
          padding: "4px 8px",
          borderRadius: 8,
          border: "1px solid var(--border)",
          background: "var(--background)",
          color: "inherit",
        }}
      >
        <option value="frames">From frames</option>
        <option value="references">From references</option>
      </select>
    </div>
  );
}

/**
 * Day one (design turn 53b).
 *
 * A production that has nothing in it yet has one job: start writing. What stood here before was
 * frame 43b — the world's inventory read back, and a rail of canon seeds — which turn 53 cut and
 * turn 83 superseded in whole. The inventory announced what the rail already says, and the seeds
 * guessed at a way of working nobody had done; turn 83 leaves them a way back, but only once the
 * plain path has been used and found wanting.
 *
 * So: a heading, a box to type in, and two ways in. Typing changes nothing — the line beneath the
 * composer is the promise, and sending it opens the Production Chat thread rather than writing a word.
 */
function DayOne({
  worldId,
  prodId,
  onOpen,
  newScene,
}: {
  worldId: string;
  prodId: string;
  onOpen: (path: string, opening?: string) => void;
  newScene: ReturnType<typeof useNewScene>;
}) {
  const [message, setMessage] = useState("");
  // Nothing is being said to yet, so what is dropped here is filed as the production's own
  // artifact rather than attached to a conversation that does not exist.
  const attachTarget = { kind: "file-artifact", worldId, production: prodId } as const;
  const send = () => {
    const text = message.trim();
    if (!text) return;
    /*
     * The first thing said about a production is the opening line of its Production Chat thread,
     * not a note that lands nowhere. This screen used to create the conversation itself, which
     * named it and nothing more: creating does not take a turn, so the studio never answered the
     * first thing anybody said to it (turn 95). The line is handed to the chat, which opens the
     * thread and says it, through the one path that does both.
     */
    setMessage("");
    onOpen("/story", text);
  };
  return (
    <>
      <div style={{ font: "400 14px/1.6 var(--font-sans)", color: "var(--muted-foreground)", maxWidth: 560 }}>
        Nothing written yet. Say what happens, and the first scene takes shape here.
      </div>
      <div className="fy-dayone-composer">
        <Composer
          value={message}
          onChange={setMessage}
          onSubmit={send}
          placeholder="Someone finds the thing they were not meant to find…"
          agentLabel="Arke"
          onAttach={() => uploadArtifacts(worldId)}
          onDictate={(text) => setMessage((prev) => (prev ? `${prev} ${text}` : text))}
          {...(hostCanAttach()
            ? {
                onAttachFiles: (files: readonly File[]) => attachHostFiles(attachTarget, files),
                onAttachText: (text: string) => attachHostText(attachTarget, text, "pasted-note.txt"),
              }
            : {})}
          autoFocus
        />
      </div>
      <div className="fy-dayone-ways">
        <button type="button" className="fy-radio" style={{ flex: 1 }} disabled={newScene.pending} onClick={() => newScene.create()}>
          <div style={{ font: "600 13px var(--font-sans)" }}>Write the first scene</div>
          <div
            style={{
              font: "400 11.5px/1.5 var(--font-sans)",
              color: "var(--muted-foreground)",
              marginTop: 4,
            }}
          >
            Straight to a scene you can shoot.
          </div>
        </button>
        <button type="button" className="fy-radio" style={{ flex: 1 }} onClick={() => onOpen("/story")}>
          <div style={{ font: "600 13px var(--font-sans)" }}>Shape the whole thing first</div>
          <div
            style={{
              font: "400 11.5px/1.5 var(--font-sans)",
              color: "var(--muted-foreground)",
              marginTop: 4,
            }}
          >
            Decide what it is before writing any of it.
          </div>
        </button>
      </div>
    </>
  );
}
