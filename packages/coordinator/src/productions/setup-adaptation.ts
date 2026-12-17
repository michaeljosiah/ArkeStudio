import { decideAdaptation, movementOrderMatches, newScreenAdaptation, screenAdaptation, screenAdaptationSourceHash,
  type ProductionSetupDraft, type ScreenAdaptationDraft, type ScreenAdaptationStep, type WorldBundle, type WorldChatMessage } from "@arke-studio/contracts";

/** The first stored human checkpoint on a screen adaptation, SPEC-052 R-11. */
export const SCREEN_ADAPTATION_DRAFT_SCHEMA_VERSION = 188;

/** Match the exact words to an author message from this setup’s own folded history. */
export function assertInventQuotes(verdicts: NonNullable<ScreenAdaptationDraft["verdicts"]>, messages: readonly WorldChatMessage[]): void {
  const authored = new Map(messages.filter(message => message.role === "user").map(message => [message.id,message.text]));
  for (const {authorQuote} of verdicts) {
    if (authorQuote && !authored.get(authorQuote.messageId)?.includes(authorQuote.quote)) {
      throw new Error("The Invent quote must match the cited author message in this setup conversation.");
    }
  }
}

export function adaptationDecision(draft: ProductionSetupDraft, bundle: WorldBundle, step: ScreenAdaptationStep, decision: "accept"|"change"|"reopen"): ProductionSetupDraft {
  if (!screenAdaptation(draft.kind, draft.source)) throw new Error("This setup has no screen adaptation.");
  const plan = draft.adaptation ?? newScreenAdaptation();
  const next = decideAdaptation(plan,step,decision);
  const story = bundle.productions.find(p => p.meta.id === draft.source!.productionId);
  if (!story) throw new Error("The source story is no longer here.");
  if (decision !== "accept") return {...draft, revision:draft.revision+1, adaptation:next};
  if (step !== "target" && plan.sourceHash !== screenAdaptationSourceHash(story)) throw new Error("The source story changed. Reopen Spine and read it again.");
  const chapters = new Set(story.chapters.filter(c=>!c.retired).map(c=>c.id));
  const units = new Map((plan.units ?? []).map(u=>[u.id,u.chapter]));
  const requireChapter = (id:string) => { if (!chapters.has(id)) throw new Error("The adaptation names an unknown source chapter: " + id); };
  if (step === "target" && draft.kind === "microdrama" && !draft.target) throw new Error("Choose the audience and delivery target before accepting.");
  if (step === "target" && draft.kind === "film" && !draft.filmTarget) throw new Error("Choose the film running time and parts before accepting.");
  if (step === "spine") {
    if ((plan.units?.length ?? 0) !== units.size) throw new Error("Give every source unit a distinct key.");
    for (const u of plan.units ?? []) requireChapter(u.chapter);
    for (const item of plan.spine?.mustSurvive ?? []) if (item.chapter) requireChapter(item.chapter);
  }
  if (step === "verdicts") {
    if (new Set(plan.verdicts?.map(v=>v.id)).size !== plan.verdicts?.length) throw new Error("Give each verdict a distinct key.");
    for (const v of plan.verdicts ?? []) {
      v.chapters.forEach(requireChapter);
      for (const id of v.units ?? []) if (!v.chapters.includes(units.get(id) ?? "")) throw new Error("The verdict's source unit must belong to a cited chapter: "+id);
    }
  }
  if (step === "season" && plan.season) {
    for (const s of plan.season.seasons) for (const e of s.episodes) e.chapters.forEach(requireChapter);
    const first = plan.season.seasons[0]!.episodes;
    // Materialise the accepted first season only. Keep already authored scripts, scene membership and bindings.
    if (draft.kind === "microdrama") {
      const episodes = first.map(e => {
        const prior = draft.episodes.find(row => row.key === e.key);
        return {...prior, key: e.key, title: e.title, scenes: prior?.scenes ?? [],
          promise: {...prior?.promise, opens: e.opens, closes: e.closes}};
      });
      if (draft.episodes.some(e=>e.scenes.length && !first.some(f=>f.key===e.key))) throw new Error("Move authored scenes out of removed episodes before accepting this season.");
      return {...draft,revision:draft.revision+1,adaptation:next,episodes};
    }
    if (plan.season.seasons.length !== 1) throw new Error("A film's movements belong to one ordered cut.");
    const keys = new Set(first.map(e => e.key));
    // Keep developed scenes with their preceding retained movement, even when the movement order changes.
    const after = new Map<string, ProductionSetupDraft["scenes"]>();
    let anchor = "";
    for (const scene of draft.scenes) {
      if (keys.has(scene.key)) { anchor = scene.key; continue; }
      if (scene.movementSynopsis && !scene.inherits && !scene.scriptBlocks?.length) continue;
      const group = after.get(anchor) ?? [];
      group.push(scene);
      after.set(anchor, group);
    }
    const scenes = [...after.get("") ?? []];
    for (const movement of first) {
      const prior = draft.scenes.find(scene => scene.key === movement.key);
      const generated = prior?.synopsis === undefined || prior.movementSynopsis;
      scenes.push({...prior, key: movement.key, title: movement.title,
        ...(generated ? {synopsis: movement.opens + "\n\n" + movement.closes, movementSynopsis: true} : {})});
      scenes.push(...after.get(movement.key) ?? []);
    }
    return {...draft, revision: draft.revision + 1, adaptation: next, scenes};
  }
  if (step === "episodes" && plan.episodes) {
    if (draft.kind === "film" && !movementOrderMatches(draft.scenes, plan)) throw new Error("Reopen Movements before removing or reordering an accepted movement.");
    const sceneKeys = new Set(draft.scenes.map(s=>s.key)), mapped = new Set(plan.episodes.scenes.map(s=>s.key));
    if (mapped.size !== plan.episodes.scenes.length || sceneKeys.size !== mapped.size || draft.scenes.some(s=>!mapped.has(s.key))) {
      throw new Error("Cite every scene in the production outline exactly once.");
    }
    for (const scene of plan.episodes.scenes) for (const ref of scene.source) {
      requireChapter(ref.chapter);
      if (ref.unit && units.get(ref.unit)!==ref.chapter) throw new Error("The scene's named unit must belong to its cited chapter.");
    }
  }
  return {...draft, revision:draft.revision+1, adaptation:next};
}
