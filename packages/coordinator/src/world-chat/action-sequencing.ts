import { arkeSpotted, ModelWorldChatActionSchema, nextShotIdIn, onlySpots, orderedShots, spottingLines, type ChatSetScorePatch, type ScorePatch, sceneCommandCandidate, sceneCommandBatchCandidate, shotDeleteBlockers,
  ReviewDecisionSchema, scriptCoverageDigests, SelectionsSchema, shotCoverage, turnActionGroups, type ModelWorldChatAction, type NewShotId, type ReviewDecision, type SceneRecord,
  type Selections, type WorldBundle, type WorldChatDependencyPreview } from "@arke-studio/contracts";
import { SceneCommandRefused, sceneCommandFrom } from "../productions/scene-commands.js";
import { applySpineCommand } from "../productions/spine.js";
import { applyPassAcceptance, applyTakeAcceptance, isBackingPass } from "../takes/review.js";

export function sceneActionCommands<T>(action: { command?: T; commands?: readonly T[] }): T[] {
  if ((action.command === undefined) === (action.commands === undefined)) throw new Error("A scene action needs command or commands, never both.");
  const commands = action.commands ? [...action.commands] : [action.command!];
  if (!commands.length || commands.length > 24) throw new Error("A scene action needs between one and 24 commands.");
  return commands;
}

/**
 * One of a conversation's scene commands as the scene writer takes it. Every way a card is planned,
 * shown, previewed and written makes its commands here, so this is where a set-score's spots become
 * Arke's (design turn 294, step 3): the chat schema never lets Arke say who placed one, the card's
 * action keeps the words Arke sent, and the person's own writes never pass this way.
 */
export function arkeSceneCommand(command: Parameters<typeof sceneCommandFrom>[0]): ReturnType<typeof sceneCommandFrom> {
  return sceneCommandFrom(command.kind === "set-score" ? { ...command, score: arkeSpotted(command.score as ChatSetScorePatch) } : command);
}

/**
 * Arke's spotting card (design turn 294a): commands that only place or remove the Score's spots are
 * Spot scene N, with each lane's cues as the card leaves them. Anything else on the card, or no spot
 * at all, is an ordinary scene card.
 */
export function spottingCard(commands: readonly { kind: string; score?: ScorePatch }[], before: SceneRecord, after: SceneRecord): { title: string; lines: Array<{ label: string; detail: string }> } | null {
  const patches = commands.map((command) => (command.kind === "set-score" ? command.score : undefined));
  if (patches.length === 0 || patches.some((patch) => patch === undefined || !onlySpots(patch))) return null;
  const named = new Set(patches.flatMap((patch) => Object.keys(patch?.spots ?? {})));
  const left = (after.score?.spots ?? []).filter((spot) => named.has(spot.id));
  const removed = (before.score?.spots ?? []).filter((spot) => named.has(spot.id) && !left.some((kept) => kept.id === spot.id)).length;
  const lines = spottingLines(left, removed);
  return lines.length === 0 ? null : { title: `Spot scene ${before.number}`, lines };
}

type SceneAction = Extract<ModelWorldChatAction, { kind: "production-scene-command" }>;
export interface TurnActionGroup {
  action: ModelWorldChatAction;
  members: ModelWorldChatAction[];
  dependencies: number[];
  scene?: { before: SceneRecord; after: SceneRecord; beforeBundle: WorldBundle };
  dependencyPreview?: { scenes: WorldChatDependencyPreview["scenes"]; beforeBundle: WorldBundle };
  /** The world as the take cards this card waits on leave its takes (issue 3417), when it waits on any. */
  chainedTakes?: { beforeBundle: WorldBundle };
}

/** Who a turn's take reviews are recorded by, and a time to stand for theirs until each is approved. */
export interface TakeReviewer { by: string; at: string }

/**
 * Explicit dependency boundaries stay separate; independent edits to one scene share a card. Given
 * the turn's reviewer, a card waiting on take cards is told the takes they leave (issue 3417).
 */
export function sequenceTurnActions(bundle: WorldBundle, actions: readonly ModelWorldChatAction[], reviewer?: TakeReviewer): TurnActionGroup[] {
  const groups: TurnActionGroup[] = turnActionGroups(actions).map(group => ({ action: actions[group.members[0]!]!,
    members: group.members.map(index => actions[index]!), dependencies: group.dependencies }));
  const created = new Map<string, CreatedShots>();
  /*
   * The shots each production's earlier scene cards in this turn add (issue 3149). A card for
   * another scene does not see them in its dry run, so it numbered its own new shots from the same
   * highest shot, and whichever card was approved second no longer had the numbers it showed.
   * Later cards number above them; each card keeps its numbers whichever lands first.
   */
  const reserved = new Map<string, string[]>();
  for (const group of groups) {
    const ancestors = new Set<number>();
    const visit = (index: number) => {
      if (ancestors.has(index)) return;
      for (const parent of groups[index]!.dependencies) visit(parent);
      ancestors.add(index);
    };
    for (const parent of group.dependencies) visit(parent);
    let working = bundle;
    // The same world with the takes moved too, kept apart so every card that read `working` before
    // still reads exactly that: only a chained take card's check is taken against this one.
    let takes = bundle, chained = false;
    const snapshots = new Map<string, WorldChatDependencyPreview["scenes"][number]>();
    for (const index of [...ancestors].sort((a, b) => a - b)) {
      const parent = groups[index]!;
      if (parent.scene && parent.action.kind === "production-scene-command") {
        working = replaceScene(working, parent.action.productionId, parent.scene.after);
        takes = replaceScene(takes, parent.action.productionId, parent.scene.after);
        snapshots.set(`${parent.action.productionId}:${parent.scene.after.id}`, { productionId: parent.action.productionId, scene: parent.scene.after });
      }
      if (parent.action.kind === "audio-spine-command") {
        working = afterSpineCommand(working, parent.action);
        takes = afterSpineCommand(takes, parent.action);
      }
      if (reviewer && TAKE_CARDS.has(parent.action.kind)) {
        takes = afterTakeCard(takes, parent.action, reviewer);
        chained = true;
      }
    }
    if (snapshots.size) group.dependencyPreview = { scenes: [...snapshots.values()], beforeBundle: working };
    if (chained) group.chainedTakes = { beforeBundle: takes };
    const { ref: _ref, after: _after, ...withoutRefs } = group.action;
    // Existing guarded callers deliberately validate passage/scope rules before the payload's
    // structural parse. Removing transport metadata must preserve that validation order.
    const allowedRefs = new Set([...ancestors].flatMap(index => groups[index]!.members.flatMap(member => member.ref ? [member.ref] : [])));
    group.action = resolveShotRefs(withoutRefs, allowedRefs, created, {
      productionId: "productionId" in withoutRefs ? withoutRefs.productionId ?? undefined : undefined,
      sceneId: "sceneId" in withoutRefs ? withoutRefs.sceneId : undefined,
    }) as ModelWorldChatAction;
    if (group.action.kind !== "production-scene-command") continue;
    const action = group.action;
    const production = working.productions.find(p => p.meta.id === action.productionId);
    const before = production?.scenes.find(scene => scene.id === action.sceneId);
    if (!before) throw new Error("That scene is unavailable for the dependency dry run.");
    const beforeBundle = working;
    const held = reserved.get(action.productionId) ?? [];
    const newShotId: NewShotId = taken => nextShotIdIn([...taken, ...held]);
    let record = before;
    const commands: NonNullable<SceneAction["commands"]> = [];
    for (const member of group.members as SceneAction[]) {
      const inserted: string[] = [];
      for (const raw of sceneActionCommands(member)) {
        const command = resolveShotRefs(raw, allowedRefs, created, action);
        const previous = new Set(orderedShots(record).map(shot => shot.id));
        record = sceneCommandCandidate(working, action.productionId, record, arkeSceneCommand(command), newShotId);
        inserted.push(...orderedShots(record).filter(shot => !previous.has(shot.id)).map(shot => shot.id));
        working = replaceScene(working, action.productionId, record);
        commands.push(command);
      }
      if (member.ref) { created.set(member.ref, { productionId: action.productionId, sceneId: action.sceneId, shotIds: inserted }); allowedRefs.add(member.ref); }
    }
    const after = sceneCommandBatchCandidate(beforeBundle, action.productionId, before, commands.map(arkeSceneCommand), newShotId);
    // Only new links supplied by the conversation. An existing shot may still need review.
    const linked = commands.flatMap(command => command.kind === "insert-shot" && command.shot.covers?.length ? [command.shot.covers] : []);
    if (linked.length) {
      const { digests, ambiguous } = scriptCoverageDigests(after);
      for (const covers of linked) {
        const ids = covers.map(cover => cover.blockId);
        if (new Set(ids).size !== ids.length || ids.some(id => ambiguous.has(id)) || shotCoverage({ covers }, digests) !== "fresh") {
          throw new Error("A new shot needs one current citation per covered block. Read get_scene again and copy each citation into covers.");
        }
      }
    }
    const blockers = shotDeletionBlockers(beforeBundle, action.productionId, before, commands);
    if (blockers.length > 0) throw new SceneCommandRefused(blockers);
    group.scene = { before, after, beforeBundle };
    const existing = new Set(orderedShots(before).map(shot => shot.id));
    reserved.set(action.productionId, [...held, ...orderedShots(after).map(shot => shot.id).filter(id => !existing.has(id))]);
    group.action = ModelWorldChatActionSchema.parse({ kind: action.kind, productionId: action.productionId, sceneId: action.sceneId,
      commands, checkReceiptIds: [...new Set(group.members.flatMap(member => member.checkReceiptIds))] });
  }
  return groups;
}

/**
 * What stands in the way of the shots a card deletes, as its authority will find it (issue 3136).
 *
 * A card deleted a scene's four shots, all pinned to the song. It was prepared and approved, and
 * only then refused: a pin, an accepted take and a storyboard panel were checked nowhere before
 * the write. They are read here off the bundle the card is prepared against, so a card that is
 * bound to be refused is never offered, and Arke is told why while it can still do something.
 *
 * The scene is the one the card starts from, before its own commands, so each shot keeps the
 * number the person sees: the dry run renumbers after every deletion, and four pinned shots
 * deleted in turn would each be reported as shot 1. A shot the same card inserts is not in that
 * scene, and is left to the authority. So are running dispatches: they are read from a journal
 * at the moment of the write, and one running now may be done by the time the card is approved.
 */
export function shotDeletionBlockers(
  bundle: WorldBundle,
  productionId: string,
  scene: SceneRecord,
  commands: readonly { kind: string; shotId?: string }[],
): string[] {
  const production = bundle.productions.find(candidate => candidate.meta.id === productionId);
  if (!production) return [];
  const present = new Set(orderedShots(scene).map(shot => shot.id));
  const deleted = commands.flatMap(command => command.kind === "delete-shot" && command.shotId !== undefined && present.has(command.shotId) ? [command.shotId] : []);
  return [...new Set(deleted.flatMap(shotId => shotDeleteBlockers(production, scene, shotId)))];
}

/**
 * The world with the song as a spine card before this one leaves it (issue 3136).
 *
 * "Unpin these shots, then delete them" is two cards in one turn, and the deletion is checked
 * against the pins. Checked against the live song, it would be refused for the very pins the
 * card before it clears. A spine card says which song it applies to by its base revision, as
 * `spineAfterDependencies` reads it for a card already prepared: one whose revision is not the
 * song's so far changes nothing here, and one the reducer refuses is refused on its own card.
 *
 * It is applied as approving it applies it, with the production's scenes read (codex on PR
 * 3265). The bare reducer is handed no scenes, so it refused `mark-sections-from-scenes` for
 * having none with a place in the song; the song stayed a revision behind here, the unpin card
 * after it was passed over for its base revision, and the deletion was refused for pins the
 * cards before it clear.
 */
function afterSpineCommand(bundle: WorldBundle, action: Extract<ModelWorldChatAction, { kind: "audio-spine-command" }>): WorldBundle {
  const production = bundle.productions.find(candidate => candidate.meta.id === action.productionId);
  if (!production || action.baseRevision !== (production.spine?.revision ?? null)) return bundle;
  let spine: typeof production.spine;
  try {
    // Only the anchors are read from it, so the time it is stamped with is never seen.
    spine = applySpineCommand(production, production.spine, action.command, production.spine?.updatedAt ?? new Date(0).toISOString());
  } catch {
    return bundle;
  }
  return { ...bundle, productions: bundle.productions.map(candidate => candidate === production ? { ...candidate, spine } : candidate) };
}

/** The cards whose change to the takes a card after them can be checked against before it lands (issue 3417). */
export const TAKE_CARDS: ReadonlySet<string> = new Set(["production-take-review", "production-take-trim"]);

/**
 * The world with a take review's or a trim's change, as approving it applies it (issue 3417): an
 * accepted clip or board selects, seeds the shot after it and clears what continued the take it
 * replaces, by the same rules as `acceptTake` and `acceptPass`; a rejection appends its review;
 * a trim moves where the shot starts. Without a reviewer only the choices move, for a card's
 * preview, which shows choices and never reviews that have not been written.
 *
 * A still's acceptance files a picture whose id is minted when it is approved, so what it leaves
 * cannot be named before then, and a card its authority would refuse leaves nothing. Either is
 * passed over: a card after it goes stale when it lands, wherever it touches that card's read.
 *
 * A board's accept is projected as its pass's segments now stand. Approved on a host that can read
 * its picture, it may first cut the board again where its picture cuts (issue 3410), minting
 * segments no projection can name: then the read of every card after it gains them, and that card
 * goes stale when it lands instead of applying to choices the board no longer has.
 */
export function afterTakeCard(bundle: WorldBundle, action: ModelWorldChatAction, reviewer?: TakeReviewer): WorldBundle {
  if (action.kind !== "production-take-review" && action.kind !== "production-take-trim") return bundle;
  const production = bundle.productions.find(candidate => candidate.meta.id === action.productionId);
  if (!production) return bundle;
  const by = reviewer?.by ?? "preview", at = reviewer?.at ?? new Date(0).toISOString();
  let selections: Selections = production.selections;
  let decisions: ReviewDecision[] = [];
  try {
    if (action.kind === "production-take-trim") {
      const current = selections[action.shotId];
      if (current?.acceptedTakeId !== action.takeId) return bundle;
      selections = { ...selections, [action.shotId]: { ...current, trimInSec: action.trimInSec } };
    } else {
      const take = production.takes.find(candidate => candidate.id === action.takeId);
      if (!take) return bundle;
      if (action.review.decision === "reject") {
        decisions = [{ ts: at, takeId: take.id, ...(action.review.shotId !== undefined ? { shotId: action.review.shotId } : {}),
          decision: "reject", by, citation: action.review.citation }];
      } else if (take.kind === "frame" || take.kind === "still") {
        return bundle;
      } else if (isBackingPass(take)) {
        ({ decisions, selections } = applyPassAcceptance(production, bundle.artifacts, selections, { takeId: take.id, by, at }));
      } else {
        const applied = applyTakeAcceptance(production, bundle.artifacts, selections, { takeId: take.id, shotId: action.review.shotId, by, at });
        decisions = [applied.decision];
        selections = applied.selections;
      }
    }
    // As a scan reads them back once written, so the check compares like with like.
    selections = SelectionsSchema.parse(selections);
    decisions = decisions.map(decision => ReviewDecisionSchema.parse(decision));
  } catch {
    return bundle;
  }
  const reviews = reviewer ? [...production.reviews, ...decisions] : production.reviews;
  return { ...bundle, productions: bundle.productions.map(candidate => candidate === production ? { ...candidate, selections, reviews } : candidate) };
}

function replaceScene(bundle: WorldBundle, productionId: string, scene: SceneRecord): WorldBundle {
  return { ...bundle, productions: bundle.productions.map(p => p.meta.id !== productionId ? p :
    { ...p, scenes: p.scenes.map(existing => existing.id === scene.id ? scene : existing) }) };
}

interface CreatedShots { productionId: string; sceneId: string; shotIds: string[] }
function resolveShotRefs<T>(command: T, allowed: ReadonlySet<string>, created: ReadonlyMap<string, CreatedShots>, scope: { productionId?: string; sceneId?: string }): T {
  const resolve = (id: string) => {
    if (!id.startsWith("ref:")) return id;
    const ref = id.slice(4), target = created.get(ref);
    if (!allowed.has(ref) || target?.shotIds.length !== 1) throw new Error(`Shot ref ${ref} must name one shot created by a preceding command or a declared dependency.`);
    if (target.productionId !== scope.productionId || target.sceneId !== scope.sceneId) throw new Error(`Shot ref ${ref} belongs to another production or scene.`);
    return target.shotIds[0]!;
  };
  const visit = (value: unknown, key?: string): unknown => {
    if (typeof value === "string" && ["shotId", "fromShotId", "toShotId", "before", "after"].includes(key ?? "")) return resolve(value);
    if (Array.isArray(value)) return key === "members" || key === "memberShotIds" ? value.map(id => resolve(String(id))) : value.map(item => visit(item));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, visit(item, name)]));
    return value;
  };
  return visit(command) as T;
}

export function dependencyPreviewWorld(bundle: WorldBundle, preview?: Pick<WorldChatDependencyPreview, "scenes">): WorldBundle {
  for (const { productionId, scene } of preview?.scenes ?? []) bundle = replaceScene(bundle, productionId, scene);
  return bundle;
}
