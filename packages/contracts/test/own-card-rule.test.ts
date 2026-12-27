import assert from "node:assert/strict";
import { it } from "node:test";
import { ModelWorldChatActionSchema } from "../src/world-chat-actions.js";
import { appliedWithoutAsking, migrateLegacyScene, newId, ownCardEligible, ownCardRequestId, takesAway, ulid, UlidSchema, type ConversationActionCard, type Scene } from "../src/index.js";

/** Which of Arke's own cards go through with nobody asked (SPEC-041 R-17a). */
const card = (actionKind: string, cardFamily: string, permissionReason: string, body: Record<string, unknown> = {}, over: Record<string, unknown> = {}, productionPreview?: unknown) =>
  ({ actionKind, cardFamily, authority: { kind: "world-store", id: "w" }, shown: { permissionReason, body: { family: cardFamily, ...(cardFamily === "authored-diff" ? { fields: [{ label: "Name", before: "Old", after: "New" }], conflicts: [], openChoices: [] } : {}), ...body },
    ...(productionPreview ? { productionPreview } : {}) }, ...over }) as unknown as ConversationActionCard;

it("applies a change that keeps what was there and costs nothing", () => {
  assert.equal(ownCardEligible(card("world-chat-sheet", "authored-diff", "authored-change")), true);
  assert.equal(ownCardEligible(card("world-chat-production-chapter", "authored-diff", "authored-change")), true);
  assert.equal(ownCardEligible(card("world-chat-voice-assignment", "setting", "authored-change")), true);
  assert.equal(ownCardEligible(card("world-chat-production-take-review", "take-review", "authored-change")), true);
  assert.equal(ownCardEligible(card("world-chat-reference-compile", "command", "spend-and-compute")), true, "work on this PC, with no provider called");
  assert.equal(ownCardEligible(card("world-chat-production-cut-export", "host-action", "export")), true, "a new file in the world's own exports");
});

it("asks for what is removed, whatever its card is called", () => {
  for (const kind of ["canon-retire", "sheet-retire", "reference-image-discard", "production-scene-delete", "production-place-plan-remove", "bench-discard"]) {
    assert.equal(ownCardEligible(card(`world-chat-${kind}`, "destructive", "destructive-change")), false, kind);
  }
  assert.equal(ownCardEligible(card("world-chat-world-archive", "destructive", "world-administration")), false);
  assert.equal(ownCardEligible(card("world-chat-production-shot-frame-clear", "command", "authored-change")), false);
  assert.equal(ownCardEligible(card("world-chat-production-scene-restore", "authored-diff", "authored-change")), false, "an older scene may hold fewer shots, and its card does not say");
  assert.equal(ownCardEligible(card("world-chat-a-kind-nobody-has-read", "command", "authored-change")), false, "a new kind asks");
});

it("asks when a clip or a shot is gone from what the card draws, and when it draws nothing", () => {
  const clip = (id: string) => ({ id, source: { kind: "artifact", artifactId: id } });
  const cut = (before: string[], after: string[]) => ({ kind: "timeline", before: { tracks: [{ id: "v1", clips: before.map(clip) }] }, after: { tracks: [{ id: "v1", clips: after.map(clip) }] }, beforeSelections: {}, afterSelections: {} });
  const scene = (...ids: string[]) => migrateLegacyScene({ id: "sc_01", slug: "a", number: 1, title: "A", status: "draft", version: 1,
    shots: ids.map((id, i) => ({ id, number: i + 1, title: id, description: "A beat.", durationSec: 4 })) } as unknown as Scene);
  for (const kind of ["world-chat-production-timeline-operation", "world-chat-editor-request"]) {
    assert.equal(ownCardEligible(card(kind, "command", "authored-change", {}, {}, cut(["a"], ["a", "b"]))), true, kind);
    assert.equal(ownCardEligible(card(kind, "command", "authored-change", {}, {}, cut(["a", "b"], ["a"]))), false, kind);
    assert.equal(ownCardEligible(card(kind, "command", "authored-change")), false, `${kind} with nothing drawn`);
  }
  assert.equal(ownCardEligible(card("world-chat-production-scene-command", "command", "authored-change", {}, {}, { kind: "scene", before: scene("s1"), after: scene("s1", "s2") })), true);
  assert.equal(ownCardEligible(card("world-chat-production-scene-command", "command", "authored-change", {}, {}, { kind: "scene", before: scene("s1", "s2"), after: scene("s1") })), false);
  assert.equal(ownCardEligible(card("world-chat-production-scene-command", "command", "authored-change")), false);
});

it("asks for what costs or might", () => {
  const take = (body: Record<string, unknown>) => card("world-chat-production-take-generation", "generation", "spend-and-compute", body);
  assert.equal(ownCardEligible(take({ cost: "No provider charge", estimatedMicroUsd: 0 })), true);
  assert.equal(ownCardEligible(take({ cost: "$0.80", estimatedMicroUsd: 800_000 })), false);
  assert.equal(ownCardEligible(take({ estimatedMicroUsd: 0, enforceableCapMicroUsd: 50_000 })), false, "a cap above nothing can be spent");
  assert.equal(ownCardEligible(take({ cost: "Included in your plan" })), false, "a cost with no figure");
  assert.equal(ownCardEligible(card("world-chat-chapter-review", "command", "external-network-action")), false, "a paid model may read it");
  assert.equal(ownCardEligible(card("world-chat-production-stage-construct", "host-action", "authored-change")), false);
});

it("asks for what only a person can do or settle", () => {
  for (const [kind, reason] of [["world-export", "export"], ["artifact-import", "host-file-access"], ["reference-import", "host-file-access"], ["voice-clone", "privacy-sensitive"]] as const) {
    assert.equal(ownCardEligible(card(`world-chat-${kind}`, "host-action", reason)), false, kind);
  }
  assert.equal(ownCardEligible(card("agent-setup-install", "setup", "external-network-action")), false);
  assert.equal(ownCardEligible(card("agent-standing-approval", "command", "world-administration")), false);
  assert.equal(ownCardEligible(card("world-chat-production-comic-script", "authored-diff", "authored-change")), false, "its reader's questions are the author's to answer");
  assert.equal(ownCardEligible(card("world-chat-canon", "authored-diff", "authored-change", { conflicts: ["The bible says otherwise."] })), false);
  assert.equal(ownCardEligible(card("world-chat-proposal", "authored-diff", "authored-change", { openChoices: ["Which of the two?"] })), false);
  assert.equal(ownCardEligible(card("world-chat-sheet", "authored-diff", "authored-change", {}, { approvalBlockedReason: "Blocked." })), false);
  assert.equal(ownCardEligible(card("world-chat-sheet", "authored-diff", "authored-change", { family: "command" })), false, "a body of another family than its card");
});

it("reads what an action does from its commands, never from its prose", () => {
  assert.equal(takesAway({ kind: "world-chat-audio-spine-command", action: { command: { kind: "delete-marker", markerId: "m1" } } }), true);
  assert.equal(takesAway({ kind: "world-chat-audio-spine-command", action: { command: { kind: "add-marker", label: "delete this later" } } }), false);
  assert.equal(takesAway({ kind: "world-chat-editor-request", commands: [{ kind: "trim" }, { kind: "ripple-delete", clipId: "c1" }] }), true);
  assert.equal(takesAway({ kind: "world-chat-bible-edit", edits: [{ op: "append-to-section", text: "remove" }] }), false);
  assert.equal(takesAway({ kind: "world-chat-bible-edit", edits: [{ op: "remove-section", heading: "Old" }] }), true);
  assert.equal(takesAway({ kind: "world-chat-production-scene-command", action: { summary: "Clear the air", command: { kind: "set-score", score: { locks: [{ kind: "must", text: "never drop the lamp" }] } } } }), false);
  assert.equal(takesAway(null), false);
});

it("asks when a field is left with nothing", () => {
  assert.equal(takesAway({ action: { change: { linkAction: "remove", links: [{ target: "ch_a", type: "friend" }] } } }), true, "a relationship");
  assert.equal(takesAway({ action: { command: { kind: "set-cover", artifactId: null } } }), true, "an album's cover");
  assert.equal(takesAway({ action: { voice: null } }), true, "a voice");
  assert.equal(takesAway({ action: { changes: { synopsis: "" } } }), true);
  assert.equal(takesAway({ action: { changes: { arcs: [] } } }), true);
  assert.equal(takesAway({ action: { changes: { masterLook: "clear" } } }), true);
  assert.equal(takesAway({ action: { change: { name: "Mara", links: [], canonRules: [] } } }), false, "a list nobody filled in");
  assert.equal(takesAway({ action: { baseHash: null, joins: [{ next: null }] } }), false, "no version before it, and no track after the last");
  assert.equal(takesAway({ action: { command: { kind: "set-title", title: "Dusk" } }, scenePlan: { before: { synopsis: null }, after: { synopsis: null } } }), false, "the scene it is stored with");
  assert.equal(takesAway({ request: { commands: [{ kind: "picture-motion", clipId: "c1", motion: null }] } }), true, "a clip's movement");
  assert.equal(ownCardEligible(card("world-chat-reference-change", "authored-diff", "authored-change", { fields: [{ label: "Attached scope", before: "Winter", after: null }] })), false);
  assert.equal(ownCardEligible(card("world-chat-reference-change", "authored-diff", "authored-change", { fields: [{ label: "Attached scope", before: null, after: "Winter" }] })), true);
});

it("records who decided: the card's own id when nobody was asked, a new one when somebody was", () => {
  const actionId = newId("act");
  assert.ok(UlidSchema.safeParse(ownCardRequestId(actionId)).success);
  const decided = (requestId: string, decision = "approve") => ({ actionId, decision: { requestId, decision } }) as unknown as ConversationActionCard;
  assert.equal(appliedWithoutAsking(decided(ownCardRequestId(actionId))), true);
  assert.equal(appliedWithoutAsking(decided(ulid())), false);
  assert.equal(appliedWithoutAsking({ actionId } as unknown as ConversationActionCard), false);
});

/**
 * Every literal a card can carry, found in the schema itself, so a removing one added later under a
 * name the rule does not read is caught here and not by somebody losing something.
 */
it("reads every word in a card's schema that takes something away", () => {
  const found = new Map<string, unknown>();
  const visit = (schema: any, path: readonly string[], open: readonly unknown[]): void => {
    const def = schema?._def;
    if (!def || open.includes(schema)) return;
    const into = (next: unknown, at = path) => visit(next, at, [...open, schema]);
    if (def.typeName === "ZodObject") for (const [key, value] of Object.entries(def.shape())) into(value, [...path, key]);
    else if (def.typeName === "ZodLiteral" || def.typeName === "ZodEnum") {
      for (const word of def.values ?? [def.value]) {
        if (typeof word !== "string" || !/(^|-)(archive|clear|delete|discard|drop|erase|purge|remove|retire|unassign)(-|$)/.test(word)) continue;
        found.set(`${path.join(".")}=${word}`, path.reduceRight<unknown>((value, key) => ({ [key]: value }), word));
      }
    } else if (def.options) for (const one of def.options.values()) into(one);
    else for (const next of [def.innerType, def.schema, def.in, def.type, def.valueType, def.left, def.right, def.getter?.()]) if (next) into(next);
  };
  for (const action of ModelWorldChatActionSchema._def.options) visit(action, [], []);
  const missed = [...found].filter(([, action]) => !takesAway({ action })).map(([name]) => name);
  assert.ok(found.size > 15, `${found.size} found`);
  // A clear sky is weather.
  assert.deepEqual(missed.filter(name => !name.endsWith("atmosphere.sky=clear")), []);
});
