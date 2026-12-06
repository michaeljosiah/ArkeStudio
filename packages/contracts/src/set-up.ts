import type { ProductionLook } from "./production-look.js";
import type { Shot, ShotFraming } from "./scene.js";

/*
 * One camera set-up, and the shots that share one (issues 3450 and 3455).
 *
 * Two readers ask whether a shot is seen from the same set-up as the shot before it, and they want
 * opposite things of the answer. A clip that opens on the last frame of the shot before has to be
 * seen from somewhere else, or its join shows: the `angle` check before a shot. A board's shots
 * seen from one set-up are one take with no cut between them: the board's prompt. Read in two
 * places the two would drift apart, and one shot would be told to move its camera by the first and
 * played on without a cut by the second. So what a set-up is, is said here once.
 */

/** Words as compared: one case, apostrophes kept inside a word, nothing else but letters and digits. */
export function comparedWords(text: string): string[] {
  return text.normalize("NFKC").toLowerCase().replace(/[’‘]/g, "'").split(/[^\p{L}\p{N}']+/u)
    .map((word) => word.replace(/^'+|'+$/g, "")).filter(Boolean);
}

/** What of a shot its set-up is read from. */
export type SetUpShot = Pick<Shot, "view" | "camera" | "framing">;

/**
 * Whether two shots of a scene are seen from the same set-up: the same view of the place and the
 * same camera. The camera is its words, which is how the craft names a set-up, with the size and
 * the angle of the frame as the scene resolves them. A shot that names no view is seen from its
 * place's own, so two that name none count as one view. A lens or a move alone does not make a new
 * set-up, so neither is read: one take can push in.
 *
 * `defaults` is the scene's camera under the production's look (`sceneUnderLook`), which a shot's
 * own framing overrides field by field.
 */
export function sameSetUp(a: SetUpShot, b: SetUpShot, defaults: ShotFraming | undefined): boolean {
  const setUp = (of: SetUpShot) => [
    of.view?.location ?? "", of.view?.viewId ?? "", comparedWords(of.camera ?? "").join(" "),
    (of.framing?.size ?? defaults?.size ?? "").trim().toLowerCase(),
    (of.framing?.angle ?? defaults?.angle ?? "").trim().toLowerCase(),
  ].join("\n");
  return setUp(a) === setUp(b);
}

/**
 * A film cut to a song. There a jump from one set-up to itself is the style and each cut lands on
 * the song's beat, so the cut's Set-ups check is not held against one, and a board of one keeps a
 * cut at every shot however many share a set-up.
 */
export function cutToASong(production: { spine: unknown; meta: { look?: Pick<ProductionLook, "preset"> | undefined } }): boolean {
  return production.spine !== null || production.meta.look?.preset === "music-video";
}

/** What of a shot decides whether it plays on from the shot before it. */
export type TakeShot = SetUpShot & Pick<Shot, "staging" | "promptOverride" | "whereabouts">;

/**
 * A board's shots as the takes its clip plays them in (issue 3455): each run of consecutive shots
 * that share a set-up is one unbroken take, and every other shot is a take of its own.
 *
 * A shot holds one line by one speaker, and a board joined its shots with a hard cut at every
 * boundary, so two people could not talk in one take: every reply forced a cut, even where the
 * camera should have stayed on both of them. A film's third chapter came out at 77 cuts in six and
 * a half minutes, one every five seconds, with each line of dialogue in a shot of its own. The
 * shots stay as they are, a line each; what changes is that the ones seen from one set-up are
 * asked for as one take, each on its own span of it.
 *
 * Beyond sharing a set-up, a shot plays on only where nothing else would be lost by it:
 * - the set-up is named, in camera words. Shots that say nothing of their camera resolve to the
 *   scene's and so all match, and a scene written that way would lose every cut it has;
 * - both are in one place (`placeOf`), since a take cannot be in two;
 * - neither is staged: a staged shot's camera is the move the Stage drew for it, which these
 *   words do not hold, and its clause on the board's clock is that shot's alone;
 * - neither carries a prompt written for the clip, which owns its shot's words, camera and all;
 * - the later one does not say the cut into it jumps in time or place (`whereabouts.jump`, issue
 *   3453): asked for as one take, a jump on purpose would be asked for as continuous action.
 */
export function unbrokenTakes<S extends TakeShot>(shots: readonly S[], input: {
  defaults: ShotFraming | undefined;
  placeOf: (shot: S) => string | undefined;
}): S[][] {
  const alone = (shot: S) => shot.staging !== undefined || (shot.promptOverride !== undefined && shot.promptOverride.capability !== "image");
  const takes: S[][] = [];
  for (const shot of shots) {
    const take = takes[takes.length - 1], before = take?.[take.length - 1];
    if (take !== undefined && before !== undefined && !alone(before) && !alone(shot) && shot.whereabouts?.jump !== true && comparedWords(shot.camera ?? "").length > 0
      && sameSetUp(before, shot, input.defaults) && input.placeOf(before) === input.placeOf(shot)) take.push(shot);
    else takes.push([shot]);
  }
  return takes;
}
