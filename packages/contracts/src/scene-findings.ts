import { effectiveFraming, sortScenes, type Shot } from "./scene.js";
import { linearizeSceneFlow, orderedShots, type SceneRecord } from "./scene-flow.js";
import { sceneUnderLook } from "./production-look.js";
import { productionShape } from "./production-shape.js";
import { sceneScore, scoreCoverage, type SceneScore } from "./arke-score.js";
import type { ProductionBundle } from "./client-state.js";

/**
 * What a review of one scene can say before anybody has read it (design turn 102).
 *
 * Turn 98 asked for a Director — an agent that reads the scene and says what is wrong in the
 * words of the specific thing wrong. That agent does not exist. What does exist is everything
 * the scene already knows about itself, and it is worth saying: a shot with nothing written, a
 * script that moved after it was read, two neighbours framed identically.
 *
 * Derived at read and never stored, for the same reason the season's findings are (SPEC-023
 * R-16): stored intelligence goes stale silently. There is no score — a number would hide the
 * sentence a creator can act on — and no finding blocks, because none of these is a reason a
 * scene cannot be generated. They are suggestions, and the strip that shows them says so.
 */

export type SceneFindingKind = "empty-shot" | "stale-coverage" | "repeated-framing" | "no-shots" | "establishing-view";

export interface SceneFinding {
  kind: SceneFindingKind;
  /** The shot it is about, where it is about one. */
  about?: string;
  /** The finding as a sentence a creator can act on. */
  message: string;
  /** What it stands on — the shot ids or values that make it true. */
  evidence: string[];
}

/** A shot with nothing in it to generate from: no script, and no prompt written over it. */
function isEmpty(shot: Shot): boolean {
  return shot.description.trim() === "" && (shot.promptOverride?.text ?? "").trim() === "";
}

/** How a shot is named in a sentence: its number where it has one, its id otherwise. */
function name(shot: Shot): string {
  return shot.number !== undefined ? `Shot ${shot.number}` : shot.id;
}

function linearVideo(production: Pick<ProductionBundle, "meta">): boolean {
  const shape = productionShape(production.meta);
  return shape.medium === "video" && shape.dispatchCapability === "video" && !shape.isBranching;
}

/** SPEC-069 R-64, SPEC-052 R-19–20. Only ask about a detail the author
 * explicitly chose to show. A name in dialogue is a place to check what
 * viewers already know, not proof that the line depends on that detail. */
export function narrationFindings(
  production: Pick<ProductionBundle, "meta" | "adaptation">,
  scene: SceneRecord,
  options: { coverage?: ReturnType<typeof scoreCoverage>; order?: readonly string[] } = {},
): Array<{ blockId: string; text: string; message: string; shotId?: string }> {
  const plan = production.adaptation?.plan;
  const blocks = scene.script?.blocks;
  if (!scene.source?.length || !blocks?.length || plan?.steps.verdicts !== "accepted" ||
    !linearVideo(production) || linearizeSceneFlow(scene).kind === "invalid") return [];
  const words = (text: string) => text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  const names = new Map<string, string>();
  for (const row of plan.verdicts ?? []) {
    if (row.kind !== "inner" || row.verdict !== "show" || !scene.source.some(ref =>
      row.chapters.includes(ref.chapter) && (!row.units?.length || (ref.unit && row.units.includes(ref.unit))))) continue;
    const name = words(row.name);
    if (name) names.set(name, row.name);
  }
  if (!names.size || new Set(blocks.map(block => block.id)).size !== blocks.length) return [];
  const coverage = options.coverage ?? scoreCoverage(scene);
  const order = options.order ?? orderedShots(scene).map(shot => shot.id);
  const lines = blocks.map(block => {
    const shots = coverage.get(block.id)?.filter(link => link.status === "fresh");
    const index = order.findIndex(id => shots?.some(link => link.shot.id === id));
    return { block, text: ` ${words(block.text)} `, index };
  });
  // Read follows the script. In Animatic use the first visible shot for
  // each block, preserving script order within a shot and unplaced lines last.
  if (options.order) {
    const position = (index: number) => index < 0 ? order.length : index;
    lines.sort((a, b) => position(a.index) - position(b.index));
  }
  return [...names].flatMap(([name, label]) => {
    const mentions = lines.filter(line => line.text.includes(` ${name} `));
    const line = mentions.find(item => item.block.kind === "dialogue");
    if (!line) return [];
    for (const earlier of mentions) {
      if (earlier === line) break;
      if (earlier.index >= 0 && (line.index < 0 || earlier.index <= line.index)) return [];
    }
    return [{ blockId: line.block.id, text: line.block.text, shotId: order[line.index],
      message: `Have viewers seen or heard about “${label}” yet? Try showing it in an earlier shot or mentioning it sooner.` }];
  });
}

/** SPEC-069 R-64. Only the director names a turn. Coverage can show whether
 * a shot belongs to it alone. How long to hold that shot is a creative call. */
export function turnFindings(
  production: Pick<ProductionBundle, "meta">,
  scene: SceneRecord,
  options: { score?: SceneScore; coverage?: ReturnType<typeof scoreCoverage>; shotIds?: ReadonlySet<string> } = {},
): Array<{ beat: number; message: string; shotId?: string }> {
  if (!scene.score?.beats?.some(beat => beat.turn?.trim()) || !linearVideo(production) || linearizeSceneFlow(scene).kind === "invalid") return [];
  const score = options.score ?? sceneScore({ scene, beats: [], defaults: undefined, nameOf: () => undefined });
  const coverage = options.coverage ?? scoreCoverage(scene);
  return score.beats.flatMap(beat => {
    const turn = beat.turn?.trim();
    if (!turn) return [];
    // Each fresh link counts once. A shot spanning another beat or carrying
    // even one stale, missing or ambiguous citation falls short of its total.
    const fresh = new Map<Shot, number>();
    for (const line of beat.lines) {
      if (!line.blockId) continue;
      for (const { shot, status } of coverage.get(line.blockId) ?? []) {
        if (status !== "fresh" || (options.shotIds && !options.shotIds.has(shot.id))) continue;
        const count = (fresh.get(shot) ?? 0) + 1;
        if (count === shot.covers?.length) return [];
        fresh.set(shot, count);
      }
    }
    const shared = fresh.keys().next().value;
    return [{
      beat: beat.number, ...(shared ? { shotId: shared.id } : {}),
      message: `Beat ${beat.number} · “${turn}” has no confirmed shot of its own. Try holding on the reaction.`,
    }];
  });
}

/** SPEC-069 R-64. Compare the written headings in this episode. The Cut can open
 * on a different shot. Only a known tight size warrants a suggestion here. */
export function openingFinding(
  production: Pick<ProductionBundle, "meta" | "episodes" | "scenes">,
  scene: SceneRecord,
  openingShotId?: string,
): (SceneFinding & { about: string }) | null {
  if (!linearVideo(production) || !scene.inherits) return null;
  const owners = production.episodes.filter(episode => episode.scenes.includes(scene.id));
  if (production.episodes.length && owners.length !== 1) return null;
  const order = owners[0]?.scenes ?? sortScenes(production.scenes).map(item => item.id);
  const index = order.indexOf(scene.id);
  if (index < 0 || index !== order.lastIndexOf(scene.id)) return null;
  const before = index > 0 ? production.scenes.find(item => item.id === order[index - 1])?.inherits : undefined;
  const place = scene.inherits.location;
  const time = scene.inherits.timeOfDay?.trim().toLowerCase();
  const previousTime = before?.timeOfDay?.trim().toLowerCase();
  const where = place && (index === 0 || (before?.location && before.location !== place));
  const when = time && (index === 0 || (previousTime && previousTime !== time));
  if (!where && !when) return null;

  const flow = linearizeSceneFlow(scene);
  if (flow.kind === "invalid") return null;
  const shot = openingShotId === undefined ? flow.shots[0]?.shot : flow.shots.find(item => item.shot.id === openingShotId)?.shot;
  if (!shot) return null;
  const size = effectiveFraming(sceneUnderLook(scene, production.meta.look), shot).size?.trim().toLowerCase();
  if (!size || !["medium", "medium close-up", "close-up", "extreme close-up", "over the shoulder"].includes(size)) return null;
  const subject = where && when ? "place and time" : where ? "place" : "time of day";
  return {
    kind: "establishing-view", about: shot.id,
    message: `${name(shot)} opens the scene (${size}). Try a wider view to establish the ${subject}.`,
    evidence: [shot.id, size, ...(where && place ? [place] : []), ...(when && time ? [time] : [])],
  };
}

export function sceneFindings(
  scene: SceneRecord,
  /**
   * Shots whose script has moved since it was last read into coverage, computed by the caller —
   * the digests are hashed in the browser, which contracts cannot do (SPEC-023's coverage rule).
   */
  staleShotIds: readonly string[] = [],
): SceneFinding[] {
  const shots = orderedShots(scene);
  if (shots.length === 0) {
    return [
      {
        kind: "no-shots",
        message: "This scene has no shots yet.",
        evidence: [scene.id],
      },
    ];
  }
  const found: SceneFinding[] = [];
  for (const shot of shots) {
    if (isEmpty(shot)) {
      found.push({
        kind: "empty-shot",
        about: shot.id,
        message: `${name(shot)} has nothing written.`,
        evidence: [shot.id],
      });
    }
  }
  const stale = new Set(staleShotIds);
  for (const shot of shots) {
    if (stale.has(shot.id)) {
      found.push({
        kind: "stale-coverage",
        about: shot.id,
        message: `${name(shot)}'s script changed after it was read.`,
        evidence: [shot.id],
      });
    }
  }
  /*
   * Neighbours framed the same way. Only neighbours: a scene may legitimately return to a wide
   * three times, and saying so every time would train a person to ignore the strip. Two in a row
   * is the case where one of them is usually meant to be something else.
   */
  for (let i = 1; i < shots.length; i += 1) {
    const before = shots[i - 1]!;
    const here = shots[i]!;
    const a = effectiveFraming(scene, before).size;
    const b = effectiveFraming(scene, here).size;
    if (a !== undefined && a === b) {
      found.push({
        kind: "repeated-framing",
        about: here.id,
        message: `${name(before)} and ${name(here)} are both ${a}.`,
        evidence: [before.id, here.id, a],
      });
    }
  }
  return found;
}

/**
 * What deleting this scene would break, in words (round 3's gap: a scene made by accident had no
 * way out, and lived in the production forever).
 *
 * Two things stop a deletion, and both are things the person can undo themselves first.
 *
 * Accepted footage, because a take is money already spent and a scene is the only thing that
 * still says which shot it was for; deleting the scene would leave paid clips in the folder
 * belonging to nothing. Reject the take or accept it elsewhere, then the scene is free.
 *
 * A routing reference, because an interactive graph names scenes by id — as its start, on either
 * end of a choice, as an ending, as an exclusion — and a deleted scene turns the branch map into
 * a promise the player cannot keep. Redraw the edge first.
 *
 * Everything else that mentions the scene is repaired in the same commit rather than refused:
 * episode membership and the selections its shots carried. Those are bookkeeping the deletion
 * owns, not decisions the person has to make twice.
 */
export function sceneDeleteBlockers(production: ProductionBundle, scene: SceneRecord): string[] {
  const reasons: string[] = [];
  const accepted = orderedShots(scene).filter((shot) => production.selections[shot.id]?.acceptedTakeId != null);
  if (accepted.length > 0) {
    reasons.push(
      `${accepted.map((s) => `shot ${s.number}`).join(", ")} ${accepted.length === 1 ? "has" : "have"} an accepted take — reject it first, or the footage is left belonging to nothing`,
    );
  }
  const routing = production.routing;
  if (routing) {
    const named: string[] = [];
    if (routing.start === scene.id) named.push("it is where the story starts");
    for (const choice of routing.choices) {
      if (choice.from === scene.id) named.push(`the choice "${choice.label}" leads out of it`);
      if (choice.to === scene.id) named.push(`the choice "${choice.label}" leads to it`);
    }
    if (routing.endings.some((e) => e.sceneId === scene.id)) named.push("it is marked as an ending");
    if (routing.excluded.some((e) => e.sceneId === scene.id)) named.push("it is on the excluded list");
    if (named.length > 0) {
      reasons.push(`the branch map still names it: ${named.slice(0, 4).join("; ")} — redraw that first`);
    }
  }
  return reasons;
}

/**
 * What a shot deletion would take with it, in the words of what stands in the way (R-39).
 *
 * The scene-level twin above is the precedent, and the discipline is the same: a person told
 * "cannot delete" learns nothing, and a person told "shot 3 has an accepted take" knows exactly
 * what to do next. Every blocker is named individually rather than folded into a count.
 *
 * `activePlans` is the caller's — plan state is folded from a journal on disk, not carried on
 * the bundle — and it names the scenes with a nonterminal plan. Everything else is derivable
 * here: the accepted selection, the spine anchor, and the storyboard panel currently drawn.
 *
 * What is deliberately NOT a blocker: takes, reviews, ledger rows and completed plans. Those
 * are immutable paid history that keeps the shot id and stays explainable as `shot deleted from
 * scene` — refusing on them would make paid work permanently un-editable.
 */
export function shotDeleteBlockers(
  production: ProductionBundle,
  scene: SceneRecord,
  shotId: string,
  activePlans: readonly { planId: string; sceneId: string; status: string }[] = [],
): string[] {
  const reasons: string[] = [];
  const shot = orderedShots(scene).find((candidate) => candidate.id === shotId);
  if (shot === undefined) return [`shot ${shotId} is not in this scene`];
  const named = `shot ${shot.number}`;

  if (production.selections[shotId]?.acceptedTakeId != null) {
    reasons.push(
      `${named} has an accepted take — reject it first, or the footage is left belonging to nothing`,
    );
  }
  if (production.spine?.anchors?.[shotId] !== undefined) {
    reasons.push(`${named} is anchored to the track — move or clear the anchor first`);
  }
  if (scene.storyboard?.panels.includes(shotId) === true) {
    reasons.push(
      `${named} is a panel in the storyboard drawn for this scene — redraw the storyboard first`,
    );
  }
  for (const plan of activePlans) {
    if (plan.sceneId !== scene.id) continue;
    reasons.push(`a dispatch for this scene is still running (${plan.planId}) — let it finish or cancel it`);
  }
  return reasons;
}
