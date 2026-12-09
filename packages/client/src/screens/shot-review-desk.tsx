import { isVideoMedia, mediaExtension, type ProductionBundle, type WorldBundle } from "@arke-studio/contracts";
import { useState } from "react";
import { Link } from "react-router";
import { ProductionConversation } from "../components/conversation.js";
import { Button } from "../components/ui.js";
import { filmReviewQuery, type FilmReviewTarget } from "../lib/film-review.js";
import { seconds } from "../lib/format.js";
import { playbackSnapshot, togglePlayback } from "../lib/audio.js";
import { mediaUrl } from "../lib/media.js";
import { reviewableTakesForShot, takeDecisions } from "../lib/selectors.js";
import { acceptTake } from "../lib/store.js";
import { takeMediaView } from "../lib/take-presentation.js";
import { TakeTileMedia } from "./production-takes.js";

function ReferenceFile({ worldSlug, path }: { worldSlug: string; path: string }) {
  const [open, setOpen] = useState(false);
  const name = path.split("/").at(-1) ?? path;
  const ext = mediaExtension(path);
  const video = isVideoMedia(path), audio = [".wav", ".mp3", ".m4a", ".ogg", ".flac", ".aac"].includes(ext);
  if (!video && !audio && ![".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"].includes(ext)) return <span>{name}</span>;
  const src = mediaUrl(worldSlug, path);
  return <details onToggle={event => setOpen(event.currentTarget.open)}><summary>{name}</summary>
    {open && (video ? <video controls src={src} aria-label={name} />
      : audio ? <audio controls src={src} aria-label={name} /> : <img src={src} alt={name} />)}
  </details>;
}

export function ShotReviewDesk({ world, production, target, targets }: {
  world: WorldBundle; production: ProductionBundle; target: FilmReviewTarget; targets: Map<string, FilmReviewTarget>;
}) {
  const { scene, shot, take } = target;
  const worldId = world.meta.worldId, prodId = production.meta.id;
  const base = `/w/${worldId}/p/${prodId}`;
  const takes = reviewableTakesForShot(production, shot.id);
  const number = takes.findIndex(t => t.id === take.id) + 1;
  const decisions = takeDecisions(production);
  const queue = production.takes.flatMap(t => {
    const item = targets.get(t.id);
    return item && decisions[t.id] === "pending" ? [item] : [];
  });
  const at = queue.findIndex(item => item.take.id === take.id);
  const next = queue.length ? queue[(at + 1) % queue.length] : undefined;
  const selected = production.selections[shot.id]?.acceptedTakeId === take.id;
  const media = takeMediaView(production, take);
  const place = new URLSearchParams({ placeTake: take.id, scene: scene.id, shot: shot.id });
  const evidence = Object.entries(take.provenance.sheets);
  return <main className="fy-prodmain fy-reviewdesk" aria-label="Shot review">
    <header><Link to={base}>{production.meta.title}</Link> · <Link to={`${base}/scenes/${scene.id}`}>Scene {scene.number} · {scene.title}</Link>
      <h1 className="fy-h1">Shot {shot.number} · {shot.title}</h1></header>
    <div className="fy-reviewdesk__columns"><section aria-label="Candidate">
      <div className="fy-reviewdesk__viewer" key={take.id}>
        <TakeTileMedia production={production} take={take} number={number} worldSlug={world.meta.slug}
          onPlay={() => { if (playbackSnapshot().status === "playing") togglePlayback(); }} />
      </div>
      <div className="fy-reviewdesk__actions"><strong>Take {number}</strong><span>{seconds(shot.durationSec)}</span>
        <Button variant="primary" disabled={selected || !media} onClick={() => acceptTake(worldId, prodId, take.id, shot.id)}>
          {selected ? "Selected for shot" : "Use this take"}</Button>
        {selected && media?.isVideo && <Link to={`${base}/cut?${place}`}>Review timeline placement</Link>}
      </div>
      {takes.length > 1 && <nav aria-label="Compare takes" className="fy-reviewdesk__actions">{takes.map((item,index) =>
        <Link key={item.id} to={filmReviewQuery({scene, shot, take:item})} aria-current={item.id === take.id ? "true" : undefined}>
          Take {index + 1}</Link>)}</nav>}
      {shot.description && <p>{shot.description}</p>}
      {(evidence.length > 0 || take.references.length > 0) && <details open><summary>References for this take</summary>
        <ul>{evidence.map(([id, version]) => <li key={id}>{world.sheets.find(s => s.id === id)?.name ?? id} · sheet v{version}</li>)}
          {take.references.map((path, index) => <li key={path + index}><ReferenceFile worldSlug={world.meta.slug} path={path} /></li>)}</ul>
      </details>}
    </section>
    <aside aria-label="Review queue and changes">
      <h2>Review queue</h2>
      <p>{queue.length} pending · {next && next.take.id !== take.id
        ? <Link to={filmReviewQuery(next)}>Next candidate · Shot {next.shot.number}</Link>
        : <Link to={base}>Return to dashboard</Link>}</p>
      <h2>Request a change</h2>
      <ProductionConversation worldId={worldId} productionId={prodId}
        entry={{kind:"takes", productionId:prodId, sceneId:scene.id, shotId:shot.id}} subject={{kind:"take",takeId:take.id}}
        dock={{title:`Arke · Shot ${shot.number}`,subject:`${shot.title} · Take ${number}`, conversationFirst:true}}
        placeholder="Describe the change to this take" emptyLine={`Discuss take ${number} of ${shot.title} with Arke.`}
        pointsEmpty="No notes yet." />
    </aside></div>
    <Link to={`${base}/generate?shot=${encodeURIComponent(shot.id)}`}>All takes for this shot</Link>
  </main>;
}
