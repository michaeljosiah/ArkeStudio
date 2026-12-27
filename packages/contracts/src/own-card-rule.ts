import type { ConversationActionRecord } from "./arke-actions.js";
import { agentFreeGenerationEligible, shotChanges, timelineReviewMarks, type ProductionCardPreview } from "./production-card-preview.js";

/**
 * Which of Arke's own cards are applied without a question (SPEC-041 R-17a; the owner, 2026-12-27:
 * "It's too much friction. I only need permission for anything destructive or incurs a cost").
 *
 * A card asks when it takes something away, when it costs or might cost, or when only a person can
 * do its part: pick a file, record a voice, answer a question the card puts, install something or
 * widen what an agent may do. Everything else is applied as the answer that prepared it ends.
 *
 * A list and never a family label, for the reason the group rule gives: a kind that is not here
 * asks, so a new kind asks until somebody has read it. Each one here keeps a version, keeps the
 * media it chose between, or is a setting that is set again the same way; the ones with a branch
 * that takes something away are stopped by that branch and not by their name (`takesAway`,
 * `previewTakesAway`).
 */
const OWN_CARD_KINDS: ReadonlySet<string> = new Set([
  // The world's records and settings.
  "world-chat-proposal", "world-chat-bible-edit", "world-chat-scene-edit", "world-chat-world-metadata",
  "world-chat-canon", "world-chat-canon-restore", "world-chat-sheet", "world-chat-sheet-restore",
  "world-chat-art-direction", "world-chat-art-direction-restore", "world-chat-artifact-metadata", "world-chat-artifact-reference",
  "world-chat-artifact-extraction-review", "world-chat-voice-assignment", "world-chat-voice-clip-review",
  "world-chat-prop-authoring", "world-chat-prop-reference",
  // References. Compiling the grid is work on this PC: no provider is called and nothing is spent.
  "world-chat-reference-change", "world-chat-reference-review", "world-chat-reference-style", "world-chat-reference-tile-lock",
  "world-chat-reference-result-use", "world-chat-reference-world-image-result-use", "world-chat-reference-master-look-result-use",
  "world-chat-reference-compile",
  // A production and its writing.
  "world-chat-production-create", "world-chat-production-metadata", "world-chat-production-series", "world-chat-production-overview",
  "world-chat-production-prose-style", "world-chat-production-style", "world-chat-production-model", "world-chat-production-comic-mode",
  "world-chat-production-season", "world-chat-production-episode", "world-chat-production-episode-order", "world-chat-production-episode-script",
  "world-chat-production-chapter", "world-chat-production-chapter-order", "world-chat-production-voice-pins", "world-chat-production-branch-canon",
  // Scenes, shots, takes and the cut.
  "world-chat-production-scene", "world-chat-production-scene-order", "world-chat-production-scene-command",
  "world-chat-production-place-plan", "world-chat-production-board-compile", "world-chat-production-take-review", "world-chat-production-take-file",
  "world-chat-production-take-trim", "world-chat-production-take-looks", "world-chat-production-join-verdicts",
  "world-chat-production-timeline-operation", "world-chat-editor-request",
  "world-chat-production-routing", "world-chat-production-routing-traversal",
  // Sound and music.
  "world-chat-production-music", "world-chat-production-audio-cue", "world-chat-production-performance-command", "world-chat-audio-spine-command",
  "world-chat-music-track-choose", "world-chat-music-track-edit", "world-chat-music-sequence-set",
  // The Bench's results: every candidate stays.
  "world-chat-bench-keep", "world-chat-bench-select",
  // New files inside this world's own exports, replacing none. A copy of the whole world opens a folder chooser, so it asks.
  "world-chat-production-board-export", "world-chat-production-interactive-export", "world-chat-production-comic-export", "world-chat-production-cut-export",
  // Stopping work can only save money. Cancelling gives up what is left of it, so that asks.
  "world-chat-artifact-extraction-stop", "world-chat-production-frame-run-pause",
]);

/**
 * Kinds that can lose a shot or a clip without a word for it, and draw what they leave: with no
 * drawing there is nothing to hold them to, so they ask. Bringing back an older scene can lose a
 * shot too and draws nothing, which is why it is not on the list.
 */
const DRAWN: Readonly<Record<string, ProductionCardPreview["kind"]>> = {
  "world-chat-production-scene": "scene", "world-chat-production-scene-command": "scene",
  "world-chat-production-timeline-operation": "timeline", "world-chat-editor-request": "timeline",
};

/** The words a command uses when it takes something away. */
const TAKES_AWAY: ReadonlySet<string> = new Set(["archive", "clear", "delete", "discard", "drop", "erase", "purge", "remove", "retire", "unassign"]);
/** Where a prepared action says what it does (`kind`, `operation`, `linkAction`). Prose is never read: a line that says "remove" removes nothing. */
const COMMAND_KEY = /(?:action|command|kind|op|operation|type)$/i;
/** Nothing here clears nothing: no version before it, no track after the last, or a title's look, which is always written whole. */
const NOTHING_IS_NORMAL: ReadonlySet<string> = new Set(["baseHash", "baseRevision", "next", "edge", "shadow", "rule", "backing"]);
/** In a change's own fields, one that is sent is one that is set, so an empty one empties it. */
const emptied = (value: unknown) => value === "" || value === "clear" || (Array.isArray(value) && value.length === 0);

/**
 * Whether a prepared action, or any command inside it, takes something away: by the word its
 * command uses, or by sending nothing for a field, which is how a cover, a voice or a synopsis is
 * cleared. Read from the payload, because the card shows a command in words: a marker deleted from
 * the audio spine and one added are the same card to look at from here. Only what was asked for is
 * read: a scene card is stored with the whole scene before and after it, most of it unchanged.
 */
export function takesAway(payload: unknown): boolean {
  const asked = (payload as { action?: unknown } | null)?.action;
  const left: Array<{ value: unknown; changes: boolean }> = [{ value: asked && typeof asked === "object" ? asked : payload, changes: false }];
  while (left.length) {
    const { value: one, changes } = left.pop()!;
    if (Array.isArray(one)) { left.push(...one.map(value => ({ value, changes: false }))); continue; }
    if (one === null || typeof one !== "object") continue;
    for (const [key, value] of Object.entries(one)) {
      if (value === null && !NOTHING_IS_NORMAL.has(key)) return true;
      if (changes && emptied(value)) return true;
      if (typeof value !== "string") left.push({ value, changes: key === "changes" });
      else if (COMMAND_KEY.test(key) && value.split("-").some(word => TAKES_AWAY.has(word))) return true;
    }
  }
  return false;
}

/** A shot or a clip that is there before and not after: gone, whatever the command that did it was called. */
function previewTakesAway(actionKind: string, preview: ProductionCardPreview | undefined): boolean {
  const drawn = DRAWN[actionKind];
  if (drawn !== undefined && preview?.kind !== drawn) return true;
  if (preview?.kind === "scene") return shotChanges(preview.before, preview.after).removed.length > 0;
  return preview?.kind === "timeline" && [...timelineReviewMarks(preview).before.values()].includes("removed");
}

/** The rule on the card alone, asked where a card is applied and again where its decision is recorded. */
export function ownCardEligible(action: ConversationActionRecord): boolean {
  const body = action.shown.body;
  if (action.approvalBlockedReason || body.family !== action.cardFamily) return false;
  // Quoted, and the figure is nothing. A quote with no figure might cost, so it asks.
  if (agentFreeGenerationEligible(action)) return true;
  if (!OWN_CARD_KINDS.has(action.actionKind)) return false;
  // Something on it is still the person's to settle, or a field that held something is left with nothing.
  if (body.family === "authored-diff" && (body.conflicts.length > 0 || body.openChoices.length > 0 ||
    body.fields.some(field => field.before && !field.after))) return false;
  return !previewTakesAway(action.actionKind, action.shown.productionPreview);
}

/**
 * The request a card is applied under: the card's own id. A person's answer always has a new id,
 * so the record says which of the two it was, on every world as it is and with nothing added to
 * it; and a card is applied once however often it is tried.
 */
export function ownCardRequestId(actionId: string): string {
  return actionId.slice(actionId.indexOf("_") + 1);
}

/** Applied by the rule, with nobody asked. */
export function appliedWithoutAsking(action: Pick<ConversationActionRecord, "actionId" | "decision">): boolean {
  return action.decision?.decision === "approve" && action.decision.requestId === ownCardRequestId(action.actionId);
}
