import {
  orderedShots,
  productionShape,
  type ModelWorldChatAction,
  type WorldBundle,
  type WorldChatCheckReceipt,
} from "@arke-studio/contracts";
import { takeLookPhotosByKey } from "../productions/take-looks.js";
import { takeStripImageId } from "./take-strip.js";

/**
 * Look before changing a shot beside a take (design turn 286, layer 3: a check, not a sentence).
 *
 * The brief and the continuity skill both say it, and on the installed app Arke still planned a
 * shot beside a take from the shots' words, asking the person which wrist the bangles were on when
 * the take showed it. In a long thread it trusted what it had said turns earlier instead of
 * looking again, so a wrong reading (a moving shot called a still) outlived the turn it was made
 * in. Prose it can skim; this it cannot. A turn that prepares a change to the picture of a shot
 * that has a take, or stands beside one, must have read the continuity skill and sampled frames
 * in that same turn. Otherwise the one corrective turn asks it to, with its tools, before the card
 * reaches the person.
 *
 * What counts as looking is deliberately coarse: any completed `sample_video` this run. Which
 * frames were the right ones is the skill's job and the model's judgement; the check only makes
 * sure the judgement was made from pictures.
 */

/** Fields whose change alters what a shot looks like at its cuts. Its title, notes and beats do not. */
const PICTURE_FIELDS: ReadonlySet<string> = new Set([
  "description", "camera", "framing", "propStates", "looks", "continuity", "durationSec", "visualFacts", "promptOverride",
]);

type SceneCommandAction = Extract<ModelWorldChatAction, { kind: "production-scene-command" }>;
type SceneCommand = NonNullable<SceneCommandAction["command"]>;

export const CUT_LOOK_SKILL = "continuity-across-cuts";
/** Said to the model when a turn files join verdicts it was shown no page for; the person is told what happened in fewer words (`personLine`). */
export const JOIN_LOOK_PROBLEM = "A join's verdict is a judgement of its two frames. Before filing verdicts, call cut_contact_sheet on an export of the cut as it stands (list_exports) with seams and joins true, judge each pair the page shows, and file each by the key the page gives. Do not rely on an earlier turn's look.";

/** How a page of joins' receipt begins its summary: the one mark that tells it from a page of every cut, whose shape it shares. */
export const JOINS_PAGE_SUMMARY = "Page of joins";
/** Said to the model when a turn files a take's look it was shown no strip of; the person is told what happened in fewer words (`personLine`). */
export const TAKE_LOOK_PROBLEM = "A take's look is a judgement of its frames. Before filing looks, call take_strip on each take as it stands, judge the page against the words it gives, and file each take by the key its strip gives. Do not rely on an earlier turn's look.";

export function cutLookProblem(
  bundle: WorldBundle,
  actions: readonly ModelWorldChatAction[],
  receipts: readonly WorldChatCheckReceipt[],
): string | null {
  /*
   * A join's verdict is a judgement of two frames (issue 3451), so the turn that files one must
   * have been shown a page of that production's joins. A key from an earlier turn's page is still
   * of the join it names, but what was seen there is not in front of Arke now, and a verdict
   * written from what it remembers saying is how a wrong reading outlives its turn. A page of
   * every cut will not do: it gives no keys, so a turn with only that is filing from memory too.
   */
  const shownJoinsOf = (productionId: string) => receipts.some((r) => r.tool === "cut-contact-sheet" && r.status === "complete" && (r.querySummary ?? "").startsWith(JOINS_PAGE_SUMMARY) &&
    r.media?.sheet?.seams !== undefined && r.media.sheet.productionId === productionId);
  if (actions.some((action) => action.kind === "production-join-verdicts" && !shownJoinsOf(action.productionId))) return JOIN_LOOK_PROBLEM;
  /*
   * A take's look is a judgement of its frames (issue 3452), held as a join's verdict is: each take
   * a turn files must have had its strip shown in the same run, as the take stands, which its key
   * says. A strip of the take before a trim gives another key, and is no look at what plays now.
   */
  // Its strip names the main photos it opened on (issue 3498): one shown before a photo was replaced is no look at the faces against it.
  const shownStrip = (productionId: string, key: string, photos: Readonly<Record<string, string>>) =>
    receipts.some((r) => r.tool === "view-image" && r.status === "complete" && r.image?.id === takeStripImageId(productionId, key, photos));
  if (actions.some((action) => {
    if (action.kind !== "production-take-looks") return false;
    const photos = takeLookPhotosByKey(bundle, bundle.productions.find((production) => production.meta.id === action.productionId), action.looks);
    return action.looks.some((look) => !shownStrip(action.productionId, look.key, photos?.[look.key] ?? {}));
  })) return TAKE_LOOK_PROBLEM;
  const read = receipts.some((r) => r.tool === "read-skill" && r.status === "complete" && (r.querySummary ?? "").startsWith(CUT_LOOK_SKILL));
  const looked = receipts.some((r) => r.tool === "sample-video" && r.status === "complete");
  if (read && looked) return null;

  for (const action of actions) {
    if (action.kind !== "production-scene-command") continue;
    const production = bundle.productions.find((p) => p.meta.id === action.productionId);
    if (!production || productionShape(production.meta).medium !== "video") continue;
    const scene = production.scenes.find((s) => s.id === action.sceneId);
    if (!scene) continue;
    const shots = orderedShots(scene);
    const takeAt = (i: number) => (i >= 0 && i < shots.length ? production.selections[shots[i]!.id]?.acceptedTakeId ?? null : null);
    const besideTake = (shotId: string) => {
      const i = shots.findIndex((shot) => shot.id === shotId);
      return i >= 0 && (takeAt(i) || takeAt(i - 1) || takeAt(i + 1)) ? i : null;
    };
    const commands = [action.command, ...(action.commands ?? [])].filter((c): c is SceneCommand => c !== undefined);
    for (const command of commands) {
      const at = touchedBesideTake(command, besideTake);
      if (at === null) continue;
      // Named exactly, so the look costs one call each rather than a search (tested on 0.5.129:
      // told only to look, it read the skill and still sampled nothing).
      const source = (i: number) => `{"kind":"production-take","productionId":"${action.productionId}","takeId":"${takeAt(i)}"}`;
      const where = [
        takeAt(at - 1) && `the last 0.3 s of shot ${shots[at - 1]!.number}'s take (source ${source(at - 1)})`,
        takeAt(at) && `the first and last 0.3 s of shot ${shots[at]!.number}'s own take (source ${source(at)})`,
        takeAt(at + 1) && `the first 0.3 s of shot ${shots[at + 1]!.number}'s take (source ${source(at + 1)})`,
      ].filter(Boolean).join("; ");
      const missing = [!read && `call read_skill for ${CUT_LOOK_SKILL}`, !looked && `look with sample_video at ${where}`]
        .filter(Boolean).join(" and ");
      return `Shot ${shots[at]!.number} has a take or stands beside one. Before changing its picture, ${missing}, then prepare the change from what you saw. Do not rely on an earlier turn's look: takes and frames change. The look is checked from this turn's receipts: in the card's checkReceiptIds cite only its scene reads.`;
    }
  }
  return null;
}

function touchedBesideTake(command: SceneCommand, besideTake: (shotId: string) => number | null): number | null {
  switch (command.kind) {
    case "edit-shot":
      return Object.keys(command.change).some((key) => PICTURE_FIELDS.has(key)) ? besideTake(command.shotId) : null;
    case "set-prompt-override":
    case "edit-stage":
      return besideTake(command.shotId);
    case "insert-shot":
      return "before" in command.at ? besideTake(command.at.before) : "after" in command.at ? besideTake(command.at.after) : null;
    default:
      return null;
  }
}
