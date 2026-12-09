import {
  PlacePlanRefused, WorldChatProductionPlacePlanActionSchema, WorldChatProductionPlacePlanRemoveActionSchema,
  type ConversationActionShownProjection, type ConversationActionTarget, type ModelWorldChatAction, type PlacePosition, type WorldChatPreparedAction,
} from "@arke-studio/contracts";
import { conversationActionDigest, ConversationActionPreparationError } from "../arke-actions/lifecycle.js";
import { applyPlacePlanChange, preparePlacePlanChange } from "../references/place-plan.js";
import { WorldStateStaleError, type WorldStatePrecondition, type WorldStore } from "../world/store.js";

type PlanAction = Extract<ModelWorldChatAction, { kind: "production-place-plan" }>;
type PlanPayload = Extract<WorldChatPreparedAction, { kind: "world-chat-production-place-plan" | "world-chat-production-place-plan-remove" }>;

function target(store: WorldStore, action: PlanAction) {
  const { productionId, sheetId, sceneId } = action;
  const bundle = store.getBundle();
  const production = bundle.productions.find(item => item.meta.id === productionId);
  const sheet = bundle.sheets.find(item => item.id === sheetId && item.type === "location");
  if (!production || !sheet || (sheet.production !== undefined && sheet.production !== productionId)) {
    throw new ConversationActionPreparationError("Read a location available to this production with get_place_plan.");
  }
  const scene = sceneId && production.scenes.find(item => item.id === sceneId);
  const sceneFile = sceneId && production.sceneFiles[sceneId];
  if (sceneId && (!scene || scene.inherits?.location !== sheetId || !sceneFile)) {
    throw new ConversationActionPreparationError("The scene must belong to this production and be set at the named location.");
  }
  const { change } = action;
  let moves = false;
  if (change.op === "edit-position") {
    moves = change.p !== undefined || change.l !== undefined || change.focalMm !== undefined;
    if (!moves && change.name === undefined) throw new ConversationActionPreparationError("Specify the new camera position, aim, lens or name.");
  }
  return { name: sheet.name, sheetId, from: sceneId && sceneFile ? { productionId, sceneId, sceneFile } : undefined,
    change: change.op === "edit-position" && moves ? { ...change, words: null } : change };
}

export function preparePlacePlanAction(store: WorldStore, action: PlanAction) {
  target(store, action);
  const common = { worldId: store.worldId, productionId: action.productionId, action };
  return action.change.op === "remove-position"
    ? WorldChatProductionPlacePlanRemoveActionSchema.parse({ ...common, kind: "world-chat-production-place-plan-remove" })
    : WorldChatProductionPlacePlanActionSchema.parse({ ...common, kind: "world-chat-production-place-plan" });
}

function cameraDescription(position: PlacePosition) {
  return `#${position.n} ${position.name} · position (${position.p.join(", ")}) · aim (${position.l.join(", ")}) · ${position.focalMm} mm`;
}

export async function placePlanActionPreview(store: WorldStore, payload: PlanPayload, targets: ConversationActionTarget[]): Promise<{ shown: ConversationActionShownProjection; changeDigest: string }> {
  const input = target(store, payload.action);
  const { base, next, files } = await preparePlacePlanChange(store, input).catch(error => {
    if (error instanceof PlacePlanRefused) throw new ConversationActionPreparationError(error.message);
    throw error;
  });
  const changeDigest = conversationActionDigest(files);
  const change = input.change;
  const n = change.op === "add-position" ? base.next : change.n;
  const before = base.positions.find(item => item.n === n);
  const after = next.positions.find(item => item.n === n);
  const ripples = [`The camera position belongs to ${input.name} and is shared by scenes set there.`];
  if (!before && files.length > 1) ripples.push(`The first Plan also updates the shared set in ${files.length - 1} other staged scene${files.length === 2 ? "" : "s"}.`);
  if (!after) {
    if (!before) throw new ConversationActionPreparationError("The camera is no longer on this Plan.");
    return { changeDigest, shown: {
      title: `Remove ${before.name} from ${input.name}`.slice(0, 200), affectedTargets: targets, ripples,
      consequence: `Removes position #${n} and its accepted picture slots from this place's Plan. The number stays retired.`,
      permissionReason: "destructive-change", body: { family: "destructive", removed: [cameraDescription(before)],
        retained: ["Existing shot staging and previously filed takes"], dependentChanges: [], blockers: [], undoAvailable: false },
    } };
  }
  const fields: Array<{ label: string; before: string | null; after: string | null }> = [
    { label: "Camera position", before: before ? cameraDescription(before) : null, after: cameraDescription(after) },
  ];
  if (before?.words || after.words) {
    const describe = (p: PlacePosition | undefined) => p?.words ? [p.words.size, p.words.angle, p.words.side,
      p.words.subject.kind === "cast" ? p.words.subject.sheetId : p.words.subject.name, p.words.over].filter(Boolean).join(" · ") : null;
    fields.push({ label: "Framing words", before: describe(before), after: describe(after) });
  }
  return { changeDigest, shown: { title: `${before ? "Edit" : "Add"} ${after.name} in ${input.name}`.slice(0, 200), affectedTargets: targets, ripples,
    consequence: `Saves position #${n} on the shared location Plan.`, permissionReason: "authored-change",
    body: { family: "authored-diff", fields, conflicts: [], openChoices: [] } } };
}

export async function executePlacePlanAction(store: WorldStore, payload: PlanPayload, changeDigest: string, options: {
  source: string; requestId: string; precondition: WorldStatePrecondition;
}) {
  await applyPlacePlanChange(store, target(store, payload.action), { ...options, verify(files) {
    // Includes the base and replacement for every staged scene affected when the first Plan seeds its set.
    if (conversationActionDigest(files) !== changeDigest) throw new WorldStateStaleError("The location Plan changed after review. Read get_place_plan again.");
  } });
  return completedPlacePlanAction(payload.action.sheetId);
}

export function completedPlacePlanAction(sheetId: string) {
  return { status: "completed" as const, receipt: { kind: "place-plan", id: sheetId, summary: "The approved camera edit was saved to the location Plan." } };
}
