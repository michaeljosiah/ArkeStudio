import { mainPhotoFor, type ConversationActionCard, type WorldBundle, type ProductionBundle } from "@arke-studio/contracts";
import { reviewableTakesForShot, shotLabel } from "../lib/selectors.js";
import { useWorld } from "../lib/store.js";
import { takeMediaView } from "../lib/take-presentation.js";
import { mediaUrl } from "../lib/media.js";
import { LookCompare } from "./look-compare.js";
import { PosterVideo } from "./player.js";

/** Display the same numbers as Takes. Keep the saved identifiers for media and approval. */
export function takeReviewLabels(action: ConversationActionCard, world: WorldBundle | null | undefined) {
  const { title, body, affectedTargets } = action.shown;
  if (action.actionKind !== "world-chat-production-take-review" || body.family !== "take-review") return;
  const production = world?.meta.worldId === action.worldId
    ? world.productions.find(p => p.meta.id === action.productionId) : undefined;
  const shotId = affectedTargets.find(target => target.kind === "shot")?.id
    ?? production?.takes.find(t => t.id === body.mediaId)?.coversShots[0];
  const takes = production && shotId ? reviewableTakesForShot(production, shotId) : [];
  function label(id: string, fallback: string) {
    const index = takes.findIndex(t => t.id === id);
    return index < 0 ? fallback : `Take ${index + 1}`;
  }
  return {
    title: title.replace(body.mediaId, label(body.mediaId, "take")),
    currentSelection: body.currentSelection && label(body.currentSelection, body.mediaKind === "image" ? "Selected image" : "Previous take"),
    history: body.reviewHistory?.map(line => line.replace(/ for (sh_\S+) · /, (_, id: string) => ` for ${shotLabel(production, id)} · `)),
  };
}

/** Seconds to the hundredth, with no trailing zeros: 4, 5.13, 9.97. */
const seconds2 = (value: number) => String(Math.round(value * 100) / 100);

export function TakeMediaFigure({ world, production, id, label, fallback }: { world: WorldBundle; production?: ProductionBundle;
  id: string | null; label: string; fallback?: { path?: string; kind: string; poster?: string } }) {
  const take = production?.takes.find(t => t.id === id);
  const artifact = world.artifacts.find(a => a.id === id && a.kind === "image");
  const view = production && take ? takeMediaView(production, take) : null;
  const path = view?.sourcePath ?? (artifact ? `artifacts/${artifact.file}` : fallback?.path);
  const kind = view ? take?.kind === "voice" ? "audio" : view.isVideo ? "video" : "image" : artifact ? "image" : fallback?.kind;
  const poster = view?.posterPath ?? fallback?.poster;
  return <figure>
    {path ? kind === "video" ? <PosterVideo src={mediaUrl(world.meta.slug, path)} label={`${label} ${id}`} {...(poster ? { poster: mediaUrl(world.meta.slug, poster) } : {})} {...(take?.segment ? { range: take.segment } : {})} />
      : kind === "audio" ? <audio controls preload="metadata" src={mediaUrl(world.meta.slug, path)} />
      : kind === "image" ? <img src={mediaUrl(world.meta.slug, path)} alt={label} onError={(event) => { event.currentTarget.hidden = true; }} />
      : <a href={mediaUrl(world.meta.slug, path)}>Open document</a> : <p>{id ? "Media unavailable" : "None"}</p>}
    {/* A board's segment cut at its picture's cuts sits on a frame's own time (issue 3410): hundredths say where. */}
    <figcaption>{label}{take ? ` · ${take.model}` : ""}{take?.segment ? ` · ${seconds2(take.segment.inSec)}–${seconds2(take.segment.outSec)}s` : ""}</figcaption>
  </figure>;
}

/** Candidate and frozen current selection share the take screen's media resolver. */
export function TakeComparisonCard({ action }: { action: ConversationActionCard }) {
  const world = useWorld();
  const body = action.shown.body;
  if (body.family !== "take-review" || world?.meta.worldId !== action.worldId) return null;
  const production = world.productions.find(p => p.meta.id === action.productionId);
  // A look put up for acceptance is a reference take, which the cells below cannot find: the card
  // read "Media unavailable" and the yes was given blind. It gets the page's Compare row (issue
  // 3474): the main photo, the candidate, and the body reference when the kit names one.
  const look = world.referenceTakes.find(t => t.id === body.mediaId && t.kind === "look");
  const kit = look?.reference ? world.referenceKits.find(k => k.sheetId === look.reference!.sheetId) : undefined;
  if (look?.reference && kit && mainPhotoFor(kit) !== null) {
    return <LookCompare worldSlug={world.meta.slug} kit={kit} picture={{ path: `references/${look.reference.sheetId}/takes/${look.id}/${look.media}`, label: "Candidate" }} />;
  }
  // Nothing chosen yet is nothing to compare with.
  const cells = [...(body.currentSelection === null ? [] : [{ id: body.currentSelection, label: "Current selection" }]), { id: body.mediaId, label: "Candidate" }];
  return <div className="fy-generation-card__grid" aria-label="Take comparison">{cells.map(({ id, label }) => <TakeMediaFigure key={label} world={world} {...(production ? { production } : {})} id={id} label={label}
    fallback={label === "Candidate" ? { path: body.mediaPath, kind: body.mediaKind, poster: body.posterPath } : { path: body.currentMediaPath, kind: body.mediaKind }} />)}</div>;
}
