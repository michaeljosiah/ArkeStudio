import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  migrateLegacyCut, orderedShots, sceneStretches, seedFirstPictureTimeline, storyTimelineFingerprint,
  type ProductionBundle, type SceneRecord, type WorldBundle,
} from "@arke-studio/contracts";
import { Button } from "../../components/ui.js";
import { mediaUrl } from "../../lib/media.js";
import { reviewableTakesForShot } from "../../lib/selectors.js";
import { isRemoteSession } from "../../lib/remote-session.js";
import { sendTimelineAssemble, sendTimelineCommands } from "../../lib/store.js";
import { AnimaticReview } from "../editor-animatic-review.js";
import { dialogueLabels } from "../editor-audio.js";
import { SceneLayoutReview } from "../editor-scene-layout.js";
import { TakeTimingPreview } from "../editor-take-timing.js";
import SavedScenePreview from "./saved-scene-preview.js";

/** The scene and the Cut share a timeline, placement review, player and order. */
export default function FilmReview({ world, production, scene, tab, disabled, onTab }: {
  world: WorldBundle; production: ProductionBundle; scene: SceneRecord;
  tab: "Performances" | "Animatic" | "Takes"; disabled: boolean; onTab: (tab: "Animatic" | "Takes") => void;
}) {
  const navigate = useNavigate();
  const { worldId, slug } = world.meta;
  const { artifacts } = world;
  const [layout, setLayout] = useState<"readings" | "again" | null>(null);
  const [watch, setWatch] = useState<number | null>(null);
  const saved = production.timeline?.status === "ready" ? production.timeline.timeline : null;
  const timeline = useMemo(() => migrateLegacyCut(saved ?? seedFirstPictureTimeline(production), production, artifacts).timeline,
    [saved, production, artifacts]);
  const stretch = sceneStretches(production, timeline).get(scene.id) ?? null;
  const cut = `/w/${worldId}/p/${production.meta.id}/cut?scene=${scene.id}`;
  const shots = orderedShots(scene);
  const returns = tab === "Takes" && shots.flatMap(shot => reviewableTakesForShot(production, shot.id)
    .flatMap((take, index) => take.kind !== "clip" || !take.completedAt ? [] : <Link key={shot.id + take.id}
      to={`/w/${worldId}/p/${production.meta.id}/generate?${new URLSearchParams({ scene: scene.id, shot: shot.id, take: take.id })}`}>
      Shot {shot.number} · Take {index + 1}{take.provider === "topview" && " · Topview return"}{production.selections[shot.id]?.acceptedTakeId === take.id ? " · Selected" : " · Review"}
    </Link>));
  const selected = Object.values(production.performanceReview.selections).filter(item => item.target.sceneId === scene.id && item.performanceId);
  const placed = new Set(timeline.tracks.flatMap(track => track.clips.flatMap(({ source }) =>
    source.kind === "performance" ? [source.performanceId] : [])));
  const pending = selected.filter(item => !placed.has(item.performanceId!));
  const fence = storyTimelineFingerprint(production);
  const locked = disabled || isRemoteSession() || production.timeline?.status === "invalid";
  const assemble = (digest?: string) => {
    setLayout(null);
    sendTimelineAssemble(worldId, production.meta.id, scene.id, saved?.revision ?? null, fence, layout === "again", digest);
  };
  const review = {
    production, worldId, sceneId: scene.id, disabled: locked, sceneFrame: null,
    urlFor: (path: string) => mediaUrl(slug, path),
    onSeek: (seconds: number) => navigate(cut + "&atFrame=" + Math.round(seconds * timeline.frameRate)),
  };
  return <section className="fy-film-review" aria-label={tab}>
    <header><div><h2>{tab}</h2>
      <p>{shots.length} shots · {selected.length} readings selected · {selected.length - pending.length} on the Cut</p>
    </div>
    {pending.length > 0 && <Button variant="primary" disabled={locked} onClick={() => setLayout("readings")}>
      {stretch ? "Place selected readings" : "Review layout with reads"}
    </Button>}
    {!stretch && !!shots.length && <Button disabled={locked} onClick={() => assemble()}>Lay out shots</Button>}
    {tab === "Animatic" && stretch && saved && <Button variant="primary" disabled={!slug} onClick={() => setWatch(0)}>Watch animatic</Button>}
    {tab !== "Animatic" && <Button onClick={() => onTab("Animatic")}>Open animatic</Button>}
    {tab === "Animatic" && production.animaticApprovals?.some(item => item.sceneId === scene.id) &&
      <Button onClick={() => onTab("Takes")}>Review takes</Button>}
    </header>
    {returns && <nav aria-label="Returned takes">
      {returns.length ? returns : <p>No footage has returned for this scene.</p>}
      <Link to={`/w/${worldId}/p/${production.meta.id}/generate?scene=${scene.id}`}>All takes for this scene</Link>
    </nav>}
    {!shots.length && <p>Add the first shot in Storyboard. In Screenplay, link each spoken line to a shot.</p>}
    {tab === "Performances" ? <div className="fy-taketiming">
      <AnimaticReview {...review} performancesOnly missingPictures range={null} decision={null} current={null} />
    </div> : !saved || !stretch ? <p>Lay out the shots on the Cut before watching the scene or preparing takes.</p> :
      <TakeTimingPreview {...review} sceneTab={tab} stretch={stretch} artifacts={artifacts} slug={slug}
        previewError={null} readLabels={dialogueLabels(timeline, production, world.sheets)}
        onWatchShot={setWatch} pauseCut={() => setWatch(null)} onReviewLayout={() => setLayout("again")}
        onInspectPicture={() => navigate(cut)}
        onCommands={(commands, label) => sendTimelineCommands(worldId, production.meta.id, commands, saved.revision, fence, label)} />}
    {layout && <SceneLayoutReview key={layout} production={production} timeline={timeline} sceneId={scene.id} artifacts={artifacts}
      disabled={locked} again={layout === "again"} addReadings={!!stretch && !!pending.length} onReadings={() => setLayout("readings")}
      onApply={assemble} onClose={() => setLayout(null)} />}
    {watch !== null && saved && stretch && <SavedScenePreview startAt={watch} production={production} timeline={saved} artifacts={artifacts}
      range={stretch} worldId={worldId} slug={slug} close={() => setWatch(null)} />}
  </section>;
}
