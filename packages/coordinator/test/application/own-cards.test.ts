import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { appliedWithoutAsking, newId, ownCardEligible, REMOTE_PREPARED_ACTION_ACCESS, migrateLegacyScene, ulid, type ConversationActionCard, type ConversationId, type Scene, type TurnId } from "@arke-studio/contracts";
import { conversationRunDependencies } from "../../src/application/conversation-runs.js";
import { ConversationActionService } from "../../src/application/conversation-actions.js";
import { OwnCards } from "../../src/application/own-cards.js";
import type { ConversationActionAuthorityAdapter, ConversationActionExecutionOutcome } from "../../src/arke-actions/lifecycle.js";
import { findArkeAction } from "../../src/arke-actions/registry.js";
import { WorldChatService } from "../../src/world-chat/service.js";
import { conversationDir, WorldChatStore } from "../../src/world-chat/store.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup, tempDir } from "../tmp.js";

const AT = "2026-12-27T15:00:00.000Z";

/**
 * Arke's own cards applied with nobody asked (SPEC-041 R-17a), over the real lifecycle. Two kinds
 * stand in for the two answers: a rename, which keeps everything, and a sheet retired, which removes.
 */
async function harness() {
  const store = await WorldStore.open(await makeTempWorld());
  closeOnCleanup(() => store.close());
  const ran: string[] = [], refused: string[] = [];
  let open = true, allowed = true;
  const sheet = store.getBundle().sheets.find(one => one.type === "character")!;
  const target = { kind: "world" as const, id: store.worldId };
  const done = (id: string): ConversationActionExecutionOutcome => ({ status: "completed", receipt: { kind: "world-version", id, summary: "Done" } });
  const rename: ConversationActionAuthorityAdapter = {
    actionKind: "world-chat-world-metadata",
    prepare: async () => ({ authority: { kind: "world-store", id: store.worldId }, authorityRevision: 1,
      shown: { title: "Rename", consequence: "Change the name", affectedTargets: [target], ripples: [], permissionReason: "authored-change",
        body: { family: "authored-diff", fields: [{ label: "Name", before: "Old", after: "New" }], conflicts: [], openChoices: [] } } }),
    validate: async () => allowed ? { ok: true } : { ok: false, reason: "blocked", detail: "The world moved." },
    execute: async action => { ran.push(action.actionId); return done(store.worldId); },
  };
  const retire: ConversationActionAuthorityAdapter = {
    actionKind: "world-chat-sheet-retire",
    prepare: async () => ({ authority: { kind: (findArkeAction("world-chat-sheet-retire") as { authority: "world-store" }).authority, id: sheet.id }, authorityRevision: 1,
      shown: { title: "Retire", consequence: "Takes it out of use", affectedTargets: [target], ripples: [], permissionReason: "destructive-change",
        body: { family: "destructive", removed: [sheet.name], retained: [], dependentChanges: [], blockers: [], undoAvailable: true } } }),
    validate: async () => ({ ok: true }),
    execute: async action => { ran.push(action.actionId); return done(sheet.id); },
  };
  const service = new ConversationActionService(store, { gate: null, actions: {}, supplied: [rename, retire], now: () => AT, isWorldOpen: () => open });
  const own = new OwnCards({ store, lifecycle: () => service.lifecycle, refused: one => { refused.push(one.reason); } });
  const conversationId = (await new WorldChatService(store.dir).create({ title: "A thread", at: AT })).id as ConversationId;
  const turnId = newId("turn") as TurnId;
  const input = (kind: "rename" | "retire", dependencies: string[] = []) => ({ conversationId, turnId, worldId: store.worldId, targets: [target], createdAt: AT,
    dependencies, baseObservations: (findArkeAction(`world-chat-${kind === "rename" ? "world-metadata" : "sheet-retire"}`) as { requiredReads: readonly string[] }).requiredReads
      .map(requirement => ({ requirement, target: store.worldId, revisionOrDigest: "1", complete: true })), ...(kind === "rename"
      ? { actionKind: rename.actionKind, payload: { kind: rename.actionKind, worldId: store.worldId, action: { kind: "world-metadata", changes: { name: "New" }, checkReceiptIds: [newId("check")] } } }
      : { actionKind: retire.actionKind, payload: { kind: retire.actionKind, worldId: store.worldId, action: { kind: "sheet-retire", sheetType: "character", sheetId: sheet.id, checkReceiptIds: [newId("check")] } } }) });
  const prepare = async (kind: "rename" | "retire", dependencies: string[] = []) => {
    const one = input(kind, dependencies);
    return { card: await service.lifecycle.prepare(one as Parameters<typeof service.lifecycle.prepare>[0]), payload: one.payload };
  };
  const read = async () => (await new WorldChatService(store.dir).load(conversationId))!;
  const card = async (id: string) => (await read()).actions.find(one => one.actionId === id)!;
  const decide = async (id: string, decision: "approve" | "deny", over: Record<string, unknown> = {}) => service.decide({ kind: "conversation-action-decide", worldId: store.worldId, conversationId,
    actionId: id as ConversationActionCard["actionId"], requestId: ulid(), decision, expectedConversationSeq: (await read()).seq, expectedStatus: "pending", ...over });
  return { store, service, own, ran, refused, conversationId, input, prepare, card, decide,
    close: () => { open = false; }, block: () => { allowed = false; } };
}

it("applies a change that keeps everything, and says nobody was asked", async () => {
  const h = await harness();
  const made = await h.prepare("rename");
  await h.own.bound([made]);
  const after = await h.card(made.card.actionId);
  assert.equal(after.status, "completed");
  assert.deepEqual(h.ran, [made.card.actionId]);
  assert.equal(appliedWithoutAsking(after), true);
  await h.own.bound([made]);
  assert.equal(h.ran.length, 1, "once, however often it is handed over");
});

it("leaves a card that removes something waiting, and one a command in it removes by", async () => {
  const h = await harness();
  const retire = await h.prepare("retire"), rename = await h.prepare("rename");
  await h.own.bound([retire, { card: rename.card, payload: { kind: "world-chat-world-metadata", action: { op: "remove" } } }]);
  assert.equal((await h.card(retire.card.actionId)).status, "pending");
  assert.equal((await h.card(rename.card.actionId)).status, "pending");
  assert.deepEqual(h.ran, []);
  assert.deepEqual(h.refused, [], "waiting for the person is not a refusal");
  assert.equal((await h.decide(retire.card.actionId, "approve")).status, "completed");
  assert.equal(appliedWithoutAsking(await h.card(retire.card.actionId)), false, "and what the person approves says so");
});

it("a card that waits for one the person decides goes when that one is done", async () => {
  const h = await harness();
  const first = await h.prepare("retire"), second = await h.prepare("rename", [first.card.actionId]);
  await h.own.bound([second, first]);
  assert.equal((await h.card(second.card.actionId)).status, "pending");
  await h.own.settle(h.conversationId);
  assert.equal((await h.card(second.card.actionId)).status, "pending", "still nothing to go on");
  await h.decide(first.card.actionId, "approve");
  await h.own.settle(h.conversationId);
  assert.equal((await h.card(second.card.actionId)).status, "completed");
  assert.deepEqual(h.ran, [first.card.actionId, second.card.actionId]);
});

it("a card whose dependency was denied is left alone", async () => {
  const h = await harness();
  const first = await h.prepare("retire"), second = await h.prepare("rename", [first.card.actionId]);
  await h.own.bound([first, second]);
  await h.decide(first.card.actionId, "deny");
  await h.own.settle(h.conversationId);
  assert.deepEqual(h.ran, []);
});

it("never sweeps up a card it was not handed", async () => {
  const h = await harness();
  const old = await h.prepare("rename"), made = await h.prepare("rename");
  await h.own.bound([made]);
  await h.own.settle(h.conversationId);
  assert.equal((await h.card(old.card.actionId)).status, "pending");
  assert.deepEqual(h.ran, [made.card.actionId]);
});

it("a card the decision refuses asks, and the reason is kept", async () => {
  const h = await harness();
  const made = await h.prepare("rename");
  h.block();
  await h.own.bound([made]);
  assert.equal((await h.card(made.card.actionId)).status, "pending");
  assert.deepEqual(h.refused, ["validation-refused"]);
  const closed = await harness(), late = await closed.prepare("rename");
  closed.close();
  await closed.own.bound([late]);
  assert.deepEqual([closed.ran, closed.refused], [[], ["wrong-world"]]);
});

it("the decision holds the rule itself: it cannot be used to approve a removal, or to deny", async () => {
  const h = await harness();
  const retire = await h.prepare("retire"), rename = await h.prepare("rename");
  assert.equal((await h.decide(retire.card.actionId, "approve", { ownRule: true })).reason, "validation-refused");
  assert.equal((await h.decide(rename.card.actionId, "deny", { ownRule: true })).reason, "validation-refused");
  assert.deepEqual(h.ran, []);
});

it("an answer's cards go as it ends when the host applies them, and wait when it does not", async () => {
  for (const applies of [true, false]) {
    const h = await harness();
    const scratchRoot = await tempDir("arke-own-cards-");
    const deps = conversationRunDependencies(h.store, {
      adapter: null, sessionInput: input => input ?? {}, scratchRoot, summaryDir: join(scratchRoot, "summary"), activeStore: () => h.store,
      query: { start: async () => "http://127.0.0.1:1234/mcp", attachLease: () => {}, detachLease: () => {}, leasedUrl: token => token },
      actions: h.service.lifecycle, jobs: () => [], exports: async () => [], actionExports: () => [], researchAllowed: () => false,
      resolveLanguageModel: async () => ({}), onTurnFailed: () => {}, onProgress: () => {}, ...(applies ? { ownCards: h.own } : {}),
    });
    const made = [h.input("rename"), h.input("retire")].map(one => ({ payload: one.payload, intent: h.service.lifecycle.createIntent(one as Parameters<typeof h.service.lifecycle.createIntent>[0]) }));
    // A finished answer carries its intents; here they are put on the thread by hand.
    const log = new WorldChatStore(conversationDir(h.store.dir, h.conversationId));
    for (const one of made) await log.append({ type: "action.prepare-intent", intent: one.intent }, { at: AT });
    await deps.bindActions!(made as unknown as Parameters<NonNullable<typeof deps.bindActions>>[0]);
    assert.deepEqual([(await h.card(made[0]!.intent.actionId)).status, (await h.card(made[1]!.intent.actionId)).status], [applies ? "completed" : "pending", "pending"]);
  }
});

/**
 * Every kind of card has been read for this rule. A new one fails here until somebody decides, and
 * asks meanwhile. The list is of what ASKS, so what is applied is everything else.
 */
const ASKS = new Set([
  // Takes something away.
  "bench-discard", "canon-retire", "production-place-plan-remove", "production-scene-delete", "production-shot-frame-clear", "reference-image-discard", "sheet-retire", "world-archive",
  // May take a shot away, and its card cannot say.
  "production-scene-restore",
  // Gives up work already begun.
  "production-export-cancel", "production-frame-run-cancel", "production-plan-cancel",
  // Costs, or might: a quote of nothing goes through as generation, and these have none.
  "artifact-extraction", "chapter-review", "production-stage-construct", "voice-audition", "production-timeline-transcribe",
  // Only a person can: a chooser, a recorder, a stage, or questions the card puts.
  "artifact-import", "production-comic-script", "production-stage-playblast", "production-take-import", "reference-image-import", "reference-import", "voice-clone", "world-export",
  // Decided on its own page, never from the card.
  "audio-studio-proposal", "effect-proposal", "picture-proposal", "transition-proposal",
].map(kind => `world-chat-${kind}`));

it("every kind of card is either on the list that asks or applied", () => {
  const kinds = Object.keys(REMOTE_PREPARED_ACTION_ACCESS).filter(kind => kind.startsWith("world-chat-"));
  assert.ok(kinds.length > 90, `${kinds.length} kinds`);
  const wrong = kinds.filter(kind => {
    const described = findArkeAction(kind) as { cardFamily: string; permissionReason: string };
    if (described.cardFamily === "generation" && described.permissionReason === "spend-and-compute") return false;
    const drawn = kind === "world-chat-production-timeline-operation" || kind === "world-chat-editor-request"
      ? { kind: "timeline", before: { tracks: [] }, after: { tracks: [] }, beforeSelections: {}, afterSelections: {} }
      : kind === "world-chat-production-scene" || kind === "world-chat-production-scene-command" ? { kind: "scene", before: null, after: migrateLegacyScene({ id: "sc_01", slug: "a", number: 1, title: "A", status: "draft", version: 1, shots: [] } as unknown as Scene) } : undefined;
    const card = { actionKind: kind, cardFamily: described.cardFamily, shown: { permissionReason: described.permissionReason,
      body: { family: described.cardFamily, fields: [], conflicts: [], openChoices: [] }, ...(drawn ? { productionPreview: drawn } : {}) } } as unknown as ConversationActionCard;
    return ownCardEligible(card) === ASKS.has(kind);
  });
  assert.deepEqual(wrong, []);
});
