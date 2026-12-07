import {
  beforeShotChecks,
  carriedLikeness,
  orderedShots,
  recordedLineSec,
  shotScoreAsk,
  shotViewChoice,
  type BeforeShotCheck,
  type BeforeShotCheckId,
  type ManifestModel,
  type ProductionBundle,
  type SceneRecord,
  type Shot,
  type WorldBundle,
} from "@arke-studio/contracts";
import { boardsForScene, shotHasFrame } from "../screens/scene-workspace/boards.js";
import { shotNumberOf } from "./selectors.js";

/** What Fix asks Arke for, an item at a time: the change, in the words the person would use. */
export const FIX_ASKS: Record<BeforeShotCheckId, string> = {
  line: "Make its line the script's, word for word, said by its speaker.",
  named: "Cite everyone seen with their @mention, and take out any words about a body's build.",
  performance: "Write its performance note: what each person wants in this beat, what they feel and how it changes, and what the body does on which words.",
  stillness: "Take out the words that tell a person to be still, and say what they do instead; a prop may stay where it is.",
  camera: "Write its camera as the film's look says; never locked off in a handheld film.",
  place: "Put its camera where a camera can stand, not in a seat or spot someone's whereabouts hold; an over-the-shoulder is over the shoulder nearer the other person.",
  light: "Name its light: where it comes from and on which side.",
  beats: "Give it a beat before and after the line, or make the shot longer.",
  frame: "It needs a start frame before its clip is made.",
  angle: "It opens on the last frame of the shot before, so give it a different view of the place or a different camera set-up from that shot.",
  faces: "It opens on the last frame of the shot before, and carries that take's faces. Look at that take with take_strip, each face beside the person's main photo, and file its likeness; where a face is not theirs, remake that take before this one is made.",
  continuity: "Write where each person and prop is as the shot before ends and as this one opens, in its whereabouts, the opening in the ending's words; where someone moves across the cut, make the words agree or show the move, and where the cut jumps in time or place on purpose, mark it a jump.",
  board: "Make it with the other shots of its board, as one clip.",
  staves: "In the Score, give each of its lines a playing (a verb done to the other person, never an adjective) and a body (what the eyes, hands and breath do, on which words), with set-score.",
  turn: "In the Score, give its beat a turn: what changes between the people in it, in a few words.",
  looks: "Its beat is intimate or tense: in the Score, name every look in it, by what each person looks at and when, a glance given once on the word it belongs to.",
  lock: "Its words break one of the scene's locks: change the words so the lock holds, or change the lock if the scene has moved on.",
};

/**
 * A shot's checks before it is made (design turns 287 and 288b), read from its own words, the
 * film's look and its board for the production's video route: the one list Generate's press row
 * and a shot's Direction (turn 292g) both show, so the two never disagree about a shot.
 *
 * Where everyone is across the cut from it (issue 3453) is always asked here: this press makes the
 * shot alone, a clip of its own, however its board would play it. The board has its own press.
 */
export function shotBeforeChecks(input: {
  world: WorldBundle;
  production: ProductionBundle;
  scene: SceneRecord;
  shot: Shot;
  model: ManifestModel | null | undefined;
}): BeforeShotCheck[] {
  const { world, production, scene, shot, model } = input;
  const pack = boardsForScene({ scene, production, artifacts: world.artifacts, sheets: world.sheets, capSec: model?.limits.maxDurationSec ?? 10,
    ...(model?.limits.storyboardPanels !== undefined ? { panelCap: model.limits.storyboardPanels } : {}) });
  const found = pack.ok ? pack.boards.find((candidate) => candidate.memberShotIds.includes(shot.id)) : undefined;
  const board = found && found.memberShotIds.length > 1 ? found : null;
  const ordered = orderedShots(scene);
  const at = ordered.findIndex((candidate) => candidate.id === shot.id);
  const previous = at > 0 ? ordered[at - 1] : undefined;
  const shotNumber = (id: string) => shotNumberOf(production, id) ?? 0;
  return beforeShotChecks({
    scene, shot, look: production.meta.look,
    clipsFrom: shot.continuity?.clipsFrom ?? production.meta.clipsFrom ?? "frames",
    hasFrame: shotHasFrame(production, world.artifacts, shot.id),
    characters: world.sheets.filter((sheet) => sheet.type === "character").map((sheet) => ({ id: sheet.id, name: sheet.name, ...(sheet.aliases ? { aliases: sheet.aliases } : {}) })),
    board: board ? { numbers: board.memberShotIds.map(shotNumber), seconds: board.durationSec } : null,
    lineSec: recordedLineSec(production, shot),
    // The shot before it and the view it names, for its angle where it opens on that shot (issue 3450).
    previous,
    viewName: shotViewChoice(scene, shot, world.sheets, world.referenceKits)?.name ?? undefined,
    // The faces of the take it opens on, as that take's look found them (issue 3498).
    carriedLikeness: carriedLikeness(production, scene, shot, world),
    // What the scene's Score asks of it (epic 3511 slice 7): its staves, its beat's turn and looks, its locks.
    score: shotScoreAsk(scene, shot),
  });
}

/** The board a shot is made in, where it shares one: Generate's Make the board. */
export function shotBoardOf(input: { world: WorldBundle; production: ProductionBundle; scene: SceneRecord; shotId: string; model: ManifestModel | null | undefined }) {
  const { world, production, scene, model } = input;
  const pack = boardsForScene({ scene, production, artifacts: world.artifacts, sheets: world.sheets, capSec: model?.limits.maxDurationSec ?? 10,
    ...(model?.limits.storyboardPanels !== undefined ? { panelCap: model.limits.storyboardPanels } : {}) });
  const board = pack.ok ? pack.boards.find((candidate) => candidate.memberShotIds.includes(input.shotId)) : undefined;
  return board && board.memberShotIds.length > 1 ? board : null;
}
