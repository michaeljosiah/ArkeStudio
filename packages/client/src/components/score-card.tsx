import {
  isAddedBlock,
  orderedShots,
  sceneScore,
  type ProductionBundle,
  type SceneRecord,
  type WorldBundle,
} from "@arke-studio/contracts";
import { mediaUrl } from "../lib/media.js";
import { shotFramePath } from "../screens/scene-workspace/boards.js";

/*
 * Arke's Score on its card (design turn 292c, 292f; epic 3511 slice 8): pictures first, the set-ups
 * the scene is shot from, then what was decided in a word or two each. An adaptation says how much
 * of the book it keeps and how much it adds, its beats and its shots; a beat scored from its intent
 * says its turn, its feel, how many looks it names and how many nots. The sentences are Arke's, in
 * the dock above the card; the card is what Approve writes.
 */

/** Whether a card's scene changes its Score: what decides that this summary is shown. */
export function scoreChanged(before: SceneRecord | null | undefined, after: SceneRecord): boolean {
  return JSON.stringify(before?.score) !== JSON.stringify(after.score);
}

export function ScoreCardSummary({ world, production, before, after }: {
  world: WorldBundle | undefined;
  production: ProductionBundle | undefined;
  before: SceneRecord | null | undefined;
  after: SceneRecord;
}) {
  const score = sceneScore({ scene: after, beats: [], defaults: undefined, nameOf: () => undefined });
  const shots = orderedShots(after);
  const blocks = after.script?.blocks ?? [];
  const scriptChanged = JSON.stringify(before?.script?.blocks) !== JSON.stringify(after.script?.blocks);
  const picture = (shotId: string): string | null => {
    if (world === undefined || production === undefined || world.meta.slug === undefined) return null;
    const path = shotFramePath(production, world.artifacts, shotId).path;
    return path === null ? null : mediaUrl(world.meta.slug, path);
  };
  const strip = score.setUps.slice(0, 4).map((setUp) => ({ letter: setUp.letter, src: setUp.shotIds[0] === undefined ? null : picture(setUp.shotIds[0]) }));
  // The one beat a card scores, where it changes one: its own words for what it decided.
  const beforeBeats = new Map((before?.score?.beats ?? []).map((beat) => [beat.id, JSON.stringify(beat)]));
  const changedBeats = (after.score?.beats ?? []).filter((beat) => beforeBeats.get(beat.id) !== JSON.stringify(beat));
  const one = !scriptChanged && changedBeats.length === 1 ? changedBeats[0]! : null;
  const view = one === null ? undefined : score.beats.find((beat) => beat.id === one.id);
  const looks = (view?.lines ?? []).flatMap((line) => line.staves?.looks ?? []);
  const named = (view?.lines ?? []).filter((line) => line.staves?.eyes !== undefined || (line.staves?.looks?.length ?? 0) > 0).length;
  const rows: Array<[string, string]> = one !== null
    ? [
        ...(one.turn === undefined ? [] : [["Turn", one.turn] as [string, string]]),
        ...(one.feel === undefined ? [] : [["Feel", one.feel] as [string, string]]),
        ["Looks", `${named} named${looks.some((look) => look.glance === true) ? ` · ${looks.filter((look) => look.glance === true).length} glance${looks.filter((look) => look.glance === true).length === 1 ? "" : "s"}` : ""}`],
        ["Not", String(one.nots?.length ?? 0)],
      ]
    : [
        ...(scriptChanged ? [["Book lines", String(blocks.filter((block) => !isAddedBlock(block.id)).length)] as [string, string]] : []),
        ...(scriptChanged ? [["Added", `${blocks.filter((block) => isAddedBlock(block.id)).length}, marked +`] as [string, string]] : []),
        ["Beats", String(after.score?.beats?.length ?? 0)],
        ...(shots.length === 0 ? [] : [["Shots", `${shots.length} on ${score.setUps.length} set-up${score.setUps.length === 1 ? "" : "s"}`] as [string, string]]),
      ];
  return (
    <section className="fy-scorecard" aria-label="Score" data-testid="score-card">
      {strip.length === 0 ? null : (
        <div className="fy-scorecard__strip">
          {strip.map((still) => (
            <span key={still.letter} data-empty={still.src === null || undefined}>
              {still.src === null ? null : <img src={still.src} alt="" draggable={false} />}
              <b>{still.letter}</b>
            </span>
          ))}
        </div>
      )}
      <dl className="fy-scorecard__rows">
        {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </section>
  );
}
