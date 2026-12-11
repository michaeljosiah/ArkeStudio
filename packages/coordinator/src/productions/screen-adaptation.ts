import {
  ScreenAdaptationRecordSchema, chapterCalled, screenAdaptationSourceHash, stampScreenSources,
  type ProductionBundle, type ProductionSetupDraft, type ScreenAdaptationDraft,
} from "@arke-studio/contracts";
import { stableJson } from "../arke-actions/digest.js";
import { sha256 } from "../world/text-files.js";
import type { WorldStore } from "../world/store.js";
import { readAudiobook } from "./audiobook.js";

export function sourceDigestRows(story: ProductionBundle, namedBeats: ReadonlyMap<string, readonly string[]>, plan?: ScreenAdaptationDraft) {
  return story.chapters.filter(ch => !ch.retired).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)).map(ch => {
    const named = namedBeats.get(ch.id);
    const beats = named?.length ? named : plan?.units?.filter(unit => unit.chapter === ch.id).map(unit => unit.name);
    return { id: ch.id, order: ch.order, called: chapterCalled(story.chapters, ch), title: ch.title,
      ...(ch.words !== undefined ? { words: ch.words } : {}), ...(ch.pov ? { pov: ch.pov } : {}), ...(ch.when ? { when: ch.when } : {}),
      ...(ch.synopsis?.trim() ? { plan: ch.synopsis.trim() } : {}), ...(beats?.length ? { beats } : {}) };
  });
}

/** The same named units that the chat lease supplies to the brief, read locally for human review. */
export async function screenSourceBeats(store: WorldStore, draft: ProductionSetupDraft) {
  const named = new Map<string, string[]>();
  if (!draft.source || (draft.kind !== "microdrama" && draft.kind !== "film")) return named;
  const story = store.getBundle().productions.find(p => p.meta.id === draft.source!.productionId);
  if (!story) return named;
  for (const chapter of story.chapters) {
    if (chapter.retired || !chapter.audiobook) continue;
    const record = await readAudiobook(store, story.meta.id, chapter.file);
    if (!record || record === "unreadable") throw new Error(`The named beats of “${chapter.title}” could not be read. Refresh the source and retry.`);
    named.set(chapter.id, (record.beats ?? []).map(beat => [beat.name, beat.whose].filter(Boolean).join(" · ")).filter(Boolean));
  }
  return named;
}

/** Freeze the source and its accepted screen plan before showing Create. */
export function freezeScreenAdaptation(draft: ProductionSetupDraft, productions: readonly ProductionBundle[], namedBeats: ReadonlyMap<string, readonly string[]>) {
  if (!draft.source || (draft.kind !== "microdrama" && draft.kind !== "film")) return undefined;
  const story = productions.find(p => p.meta.id === draft.source!.productionId);
  const plan = draft.adaptation;
  const target = draft.kind === "film" ? draft.filmTarget : draft.target;
  if (!story || !target || !plan || [plan.steps.target, plan.steps.spine, plan.steps.verdicts, plan.steps.season].some(step => step !== "accepted")
      || !plan.spine || !plan.verdicts?.length || !plan.season) {
    throw new Error("Accept the adaptation through its season or film movements before creating the production.");
  }
  if (plan.sourceHash !== screenAdaptationSourceHash(story)) throw new Error("The source story changed. Review the adaptation again.");
  const chapters = story.chapters.filter(ch => !ch.retired).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  const byChapter = new Map(chapters.map(ch => [ch.id, ch]));
  const units = new Map((plan.units ?? []).map(u => [u.id, u.chapter]));
  const cite = (refs: readonly { chapter: string; unit?: string }[]) => stampScreenSources(refs, byChapter, units);
  const digestHash = sha256(stableJson({ story: story.meta.id, chapters: sourceDigestRows(story, namedBeats, plan) }));
  const { episodes: proposedScenes, offered: _offered, ...accepted } = plan;
  const perScene = plan.steps.episodes === "accepted" ? proposedScenes : undefined;
  if (plan.steps.episodes === "accepted" && !perScene) throw new Error("The accepted scene citations are missing.");
  const record = ScreenAdaptationRecordSchema.parse({ version: 1, source: { productionId: story.meta.id, digestHash },
    target, plan: { ...accepted, ...(perScene ? { episodes: perScene } : {}) } });
  const scenes = new Map(perScene?.scenes.map(scene => [scene.key, cite(scene.source)]));
  if (perScene && (scenes.size !== draft.scenes.length || scenes.size !== perScene.scenes.length || draft.scenes.some(s => !scenes.has(s.key)))) {
    throw new Error("Match the adaptation's scene citations to every scene in the creation plan.");
  }
  const firstSeason = plan.season.seasons[0]!.episodes;
  const episodes = new Map(firstSeason.map(ep => [ep.key, cite(ep.chapters.map(chapter => ({chapter})))]));
  // A developed film can have several scenes inside one movement. Its final step pins those scenes individually.
  const physical = draft.kind === "microdrama" ? draft.episodes : perScene ? undefined : draft.scenes;
  if (episodes.size !== firstSeason.length || (physical && (episodes.size !== physical.length || physical.some(part => !episodes.has(part.key))))) {
    throw new Error("Match the adaptation's first season or film movements to the creation plan.");
  }
  return { record, scenes: !perScene && draft.kind === "film" ? episodes : scenes, episodes };
}
