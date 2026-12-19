import { z } from "zod";
import { SceneRecordSchema, orderedShots } from "./scene-flow.js";
import type { SceneRecord } from "./scene-flow.js";
import type { AgentGrantScope, ConversationActionRecord } from "./arke-actions.js";
import { ProductionTimelineSchema, type ProductionTimeline } from "./timeline.js";
import { SelectionsSchema, type ShotSelection } from "./scene.js";

/** Frozen review content is part of the approval digest (SPEC-051 R-50..R-55). */
export const PRODUCTION_CARD_PREVIEW_SCHEMA_VERSION = 62;
export const PRODUCTION_TIMELINE_CARD_SCHEMA_VERSION = 63;
// Spelled out and annotated (TS7056): inferred, this union carried the whole scene record into every
// schema that holds a card, and the engine's declaration bundle refused WorldChatLoadedSchema as too
// long to serialize, which stopped the desktop build.
export type ProductionCardPreview =
  | {
      kind: "production"; title: string; medium: string; productionKind: string;
      aspect: string | null; frameRate: number; series: string | null;
      season: string | null; episodes: number;
      style: string | null; model: string | null;
    }
  | { kind: "scene"; before: SceneRecord | null; after: SceneRecord }
  | { kind: "timeline"; before: ProductionTimeline; after: ProductionTimeline;
      beforeSelections: Record<string, ShotSelection>; afterSelections: Record<string, ShotSelection>;
      range: { startFrame: number; endFrame: number } | null }
  | { kind: "export"; preset: string; durationSec: number | null; subtitles: string;
      dimensions: string; frameRate: number; scope: string;
      /** A copy that fits this many megabytes (SPEC-038 R-76); `dimensions` are then the copy's. */
      fitsInMb?: number };
export const ProductionCardPreviewSchema: z.ZodType<ProductionCardPreview, z.ZodTypeDef, unknown> = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("production"), title: z.string(), medium: z.string(), productionKind: z.string(),
    aspect: z.string().nullable(), frameRate: z.number().positive(), series: z.string().nullable(),
    season: z.string().nullable(), episodes: z.number().int().nonnegative(),
    style: z.string().nullable(), model: z.string().nullable(),
  }).strict(),
  z.object({ kind: z.literal("scene"), before: SceneRecordSchema.nullable(), after: SceneRecordSchema }).strict(),
  z.object({ kind: z.literal("timeline"), before: ProductionTimelineSchema, after: ProductionTimelineSchema,
    beforeSelections: SelectionsSchema, afterSelections: SelectionsSchema,
    range: z.object({ startFrame: z.number().int().nonnegative(), endFrame: z.number().int().nonnegative() }).strict().nullable(),
  }).strict(),
  z.object({ kind: z.literal("export"), preset: z.string(), durationSec: z.number().nonnegative().nullable(), subtitles: z.string(),
    dimensions: z.string(), frameRate: z.number().positive(), scope: z.string(), fitsInMb: z.number().int().positive().optional() }).strict(),
]);

export function shotChanges(before: SceneRecord | null, after: SceneRecord) {
  const old = before ? orderedShots(before) : [];
  const next = orderedShots(after);
  const byId = new Map(old.map((shot, index) => [shot.id, { shot, index }]));
  return {
    shots: next.map((shot, index) => {
      const previous = byId.get(shot.id);
      const { number: _oldNumber, ...oldContent } = previous?.shot ?? shot;
      const { number: _newNumber, ...content } = shot;
      return { shot, from: previous ? previous.index + 1 : null,
        inserted: !previous, moved: !!previous && previous.index !== index,
        changed: !!previous && JSON.stringify(oldContent) !== JSON.stringify(content) };
    }),
    removed: old.filter(shot => !next.some(current => current.id === shot.id)),
  };
}

/** Pure visual marks over the authority's frozen clip and selection records. */
export function timelineReviewMarks(preview: Extract<ProductionCardPreview, { kind: "timeline" }>) {
  const records = (timeline: ProductionTimeline) => new Map(timeline.tracks.flatMap(track => track.clips.map(clip => [clip.id, { track: track.id, clip }] as const)));
  const before = records(preview.before), after = records(preview.after);
  const oldMarks = new Map<string, string>(), newMarks = new Map<string, string>();
  for (const [id, value] of before) {
    if (!after.has(id)) oldMarks.set(id, "removed");
    else if (JSON.stringify(value) !== JSON.stringify(after.get(id))) { oldMarks.set(id, "changed"); newMarks.set(id, "changed"); }
  }
  for (const [id, value] of after) {
    if (!before.has(id)) newMarks.set(id, "inserted");
    const source = value.clip.source;
    if (before.has(id) && source.kind === "shot" && JSON.stringify(preview.beforeSelections[source.shotId]) !== JSON.stringify(preview.afterSelections[source.shotId])) {
      oldMarks.set(id, "changed"); newMarks.set(id, "changed");
    }
  }
  return { before: oldMarks, after: newMarks };
}

/** A family label alone cannot authorise a group gesture: commands can also export or delete. */
export function groupApprovalEligible(action: ConversationActionRecord): boolean {
  if (!["authored-diff", "command"].includes(action.cardFamily) || action.shown.body.family !== action.cardFamily ||
      action.shown.permissionReason !== "authored-change" || action.approvalBlockedReason) return false;
  const preview = action.shown.productionPreview;
  if (action.actionKind === "world-chat-production-create" || action.actionKind === "world-chat-production-metadata") {
    return preview?.kind === "production" && action.authority.kind === "production-store";
  }
  if (action.actionKind === "world-chat-production-scene-command" || action.actionKind === "world-chat-production-scene") {
    return preview?.kind === "scene" && action.authority.kind === (action.actionKind === "world-chat-production-scene" ? "proposal-manager" : "scene-store") && !shotChanges(preview.before, preview.after).removed.length;
  }
  // These registered authorities have no spend, host, export, privacy or deletion branch.
  return ["rename-world", "world-chat-bible-edit", "world-chat-scene-edit"].includes(action.actionKind);
}

/**
 * The cards a paired agent's "Approve all like this" may cover beyond the group rule above
 * (SPEC-067 R-25, amended 2026-12-15; issue 3668).
 *
 * The group rule is narrow for a reason of its own: its gesture approves cards drawn together,
 * so it takes the kinds whose whole change the group draws. A grant approves a later card that
 * nobody is looking at whichever kind it is, and R-25 gives its reach in words: authored changes
 * with no spend, destruction, export, host chooser or private material. Held to the group's
 * list, a grant was never offered on a sheet, a Canon entry or a voice assignment, which are the
 * cards an agent fills a world with: sixty-seven of them had to be answered one at a time.
 *
 * Still a list and never a family label, for the reason the group rule gives: a command can
 * remove something under an authored change. Each kind here was read for a branch that removes,
 * spends, exports or reaches the host, and has none; what each writes keeps its history or is
 * decided again the same way (a sheet and a Canon entry are versioned and restored, a voice
 * assignment and a production's model are settings, a take accepted can be rejected). A scene
 * command that removes a shot stays the group rule's to refuse, and a timeline operation is
 * taken only when its preview removes no clip.
 */
const AGENT_GRANT_KINDS: ReadonlySet<string> = new Set([
  // The world's records.
  "world-chat-sheet", "world-chat-canon", "world-chat-world-metadata", "world-chat-art-direction", "world-chat-voice-assignment",
  "world-chat-artifact-metadata", "world-chat-artifact-reference", "world-chat-reference-result-use",
  // A paired agent's own (issue 3670): what comes in through the world's inbox, and a filed picture used as a reference. No chooser on the PC opens for either.
  "agent-file-inbox", "agent-use-filed-picture",
  // A production's.
  "world-chat-production-episode", "world-chat-production-season", "world-chat-production-overview", "world-chat-production-model", "world-chat-production-style",
  "world-chat-production-episode-order", "world-chat-production-scene-order", "world-chat-production-take-review", "world-chat-production-take-file",
  "world-chat-production-timeline-operation",
]);
const AGENT_GRANT_FAMILIES: readonly string[] = ["authored-diff", "command", "setting", "take-review"];

export function agentGrantEligible(action: ConversationActionRecord): boolean {
  if (groupApprovalEligible(action)) return true;
  if (!AGENT_GRANT_KINDS.has(action.actionKind) || !AGENT_GRANT_FAMILIES.includes(action.cardFamily) || action.shown.body.family !== action.cardFamily ||
      action.shown.permissionReason !== "authored-change" || action.approvalBlockedReason) return false;
  if (action.actionKind !== "world-chat-production-timeline-operation") return true;
  const preview = action.shown.productionPreview;
  return preview?.kind === "timeline" && ![...timelineReviewMarks(preview).before.values()].includes("removed");
}

/**
 * A generation card with nothing to pay (SPEC-067 R-25a): its quote is a figure, and the figure
 * is zero, as a model run on the person's own PC is. A card that names a cost and no figure is
 * not, and neither is one whose reason is what it discloses rather than what it spends (a voice
 * audition, a transcription). Never part of "Approve all like this": only a standing approval
 * that names generation reaches these, because what they cost is the person's machine for as
 * long as they run.
 */
export function agentFreeGenerationEligible(action: ConversationActionRecord): boolean {
  const body = action.shown.body;
  return action.cardFamily === "generation" && body.family === "generation" && action.shown.permissionReason === "spend-and-compute" &&
    !action.approvalBlockedReason && body.estimatedMicroUsd === 0 && (body.enforceableCapMicroUsd ?? 0) === 0;
}

/** Whether a grant of this scope takes this card. Asked where a grant approves and again where the decision is recorded. */
export function agentGrantCovers(action: ConversationActionRecord, scope: AgentGrantScope): boolean {
  if (scope === "everything") return true;
  return scope === "changes" ? agentGrantEligible(action) : agentFreeGenerationEligible(action);
}

export function dependencyOrder<T extends { actionId: string; dependencies: readonly string[] }>(actions: readonly T[]): T[] {
  const remaining = [...actions], result: T[] = [];
  const ids = new Set(actions.map(action => action.actionId));
  while (remaining.length) {
    const index = remaining.findIndex(action => action.dependencies.every(id => !ids.has(id) || result.some(one => one.actionId === id)));
    if (index < 0) throw new Error("The card group has a dependency cycle.");
    result.push(remaining.splice(index, 1)[0]!);
  }
  return result;
}
