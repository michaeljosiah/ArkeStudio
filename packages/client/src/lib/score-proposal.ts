import type { ConversationActionCard, SceneRecord, SceneScoreRecord } from "@arke-studio/contracts";

/**
 * Arke's Score for a scene, waiting on its card (design turn 292g): the newest pending card in the
 * open conversation whose scene would change its Score. A shot's Direction shows it in the story
 * editor's grey until it is kept, as a chapter shows Arke's draft, and Keep and Discard decide the
 * same card the dock shows.
 */
export interface ScoreProposal {
  worldId: string;
  conversationId: string;
  actionId: string;
  seq: number;
  status: "pending" | "stale";
  /** The Score the card would leave the scene with. */
  score: SceneScoreRecord | undefined;
}

export function pendingScoreProposal(
  workspace: { conversationId: string; actions: readonly ConversationActionCard[]; seq: number } | null | undefined,
  productionId: string,
  sceneId: string,
): ScoreProposal | null {
  if (workspace === null || workspace === undefined) return null;
  // A conversation read before it held cards has none.
  for (const action of [...(workspace.actions ?? [])].reverse()) {
    if (action.status !== "pending") continue;
    // A scene's id is its production's own: another production's conversation, still open, can hold
    // a card for a scene of the same id (codex on PR 3520).
    if (action.productionId !== productionId) continue;
    const preview = action.shown.productionPreview;
    if (preview?.kind !== "scene") continue;
    const after = preview.after as SceneRecord | null | undefined;
    const before = preview.before as SceneRecord | null | undefined;
    if (after === null || after === undefined || after.id !== sceneId) continue;
    if (JSON.stringify(after.score) === JSON.stringify(before?.score)) continue;
    return { worldId: action.worldId, conversationId: action.conversationId, actionId: action.actionId, seq: workspace.seq, status: "pending", score: after.score };
  }
  return null;
}
