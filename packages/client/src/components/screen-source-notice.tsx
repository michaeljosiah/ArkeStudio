import { lazy, Suspense, useState } from "react";
import { audiobookHeading, chapterNumber, type ClientMessage, type ProductionBundle, type ScreenSourceCitation, type WorldBundle } from "@arke-studio/contracts";

const SourceReview = lazy(() => import("./screen-source-review.js"));
export type ScreenSourceTarget = Extract<ClientMessage, { kind: "keep-screen-source" }>["target"];

export function screenSourceChanges(story: ProductionBundle | undefined, pins: readonly ScreenSourceCitation[]) {
  const seen = new Set<string>();
  return pins.flatMap(pin => {
    const key = `${pin.chapter}:${pin.hash}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const chapter = story?.chapters.find(c => c.id === pin.chapter && !c.retired);
    if (chapter?.bodyHash === pin.hash) return [];
    return [{ key, pin, chapter, title: chapter && story ? audiobookHeading(chapterNumber(story.chapters, chapter), chapter.title) : pin.chapter,
      status: !chapter ? "Source removed" : chapter.bodyHash ? "Source changed" : "Source unavailable" }];
  });
}

export function ScreenSourceNotice({ world, production, target, record }: {
  world: WorldBundle; production: ProductionBundle; target: ScreenSourceTarget;
  record: { version: number; source?: ScreenSourceCitation[] };
}) {
  const storyId = production.adaptation?.source.productionId;
  if (!storyId || !record.source?.length) return null;
  const changes = screenSourceChanges(world.productions.find(p => p.meta.id === storyId), record.source);
  return changes.length ? <SourceButton worldId={world.meta.worldId} productionId={production.meta.id} storyId={storyId}
    target={target} version={record.version} changes={changes} /> : null;
}

function SourceButton({ worldId, productionId, storyId, target, version, changes }: {
  worldId: string; productionId: string; storyId: string; target: ScreenSourceTarget; version: number; changes: ReturnType<typeof screenSourceChanges>;
}) {
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const label = changes[0]!.status;
  return <>
    <button type="button" className="fy-linkbtn" aria-haspopup="dialog" onClick={() => setOpenedAt(version)}>
      {label}{changes.length > 1 ? ` (${changes.length})` : ""}
    </button>
    {openedAt !== null && <Suspense fallback={<span role="status">Opening comparison…</span>}>
      <SourceReview worldId={worldId} productionId={productionId} storyId={storyId} target={target}
        expectedVersion={openedAt} moved={version !== openedAt} changes={changes} onClose={() => setOpenedAt(null)} />
    </Suspense>}
  </>;
}
