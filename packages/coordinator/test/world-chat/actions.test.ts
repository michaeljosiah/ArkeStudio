import { compileProductionTimelineRequest, freezeProductionTimeline, productionTimelineBody } from "../../src/world-chat/production-timeline.js";
import { savedCutJoins } from "../../src/productions/join-verdicts.js";
import { cutChecks, type JoinVerdictInput, type TimelineClipCommand } from "@arke-studio/contracts";
import { currentTakeLook, takeLookKey, type TakeLookInput } from "@arke-studio/contracts";
import { takeStripImageId } from "../../src/world-chat/take-strip.js";
import { setTrim } from "../../src/takes/review.js";
import { saveComicScript } from "../../src/productions/graphic-novel.js";
import { CHAPTER_WORD_COUNT_LABEL, chapterWordTotal, countWords, measuredChapterWords, proposedBatchWords, proposedChapterWords } from "@arke-studio/contracts";
import { assembleContext } from "../../src/world-chat/context.js";
import { productionEditorCardPreview, readEditorRequestByAction } from "../../src/productions/editor-requests.js";
import { ConversationActionService } from "../../src/application/conversation-actions.js";
import { prepareConversationTakeReview } from "../../src/application/conversation-take-review.js";
import { applyTimelineCommand } from "../../src/productions/timeline.js";
import { productionFrameRate, storyTimelineFingerprint } from "@arke-studio/contracts";
import { wav } from "../audio/helpers.js";
import { testRecording } from "../audio/recording.js";
import { currentPerformanceTarget, keepPerformanceRecording } from "../../src/audio/performances.js";
import { reviewPerformance } from "../../src/audio/performance-review.js";
import { benchReadRows } from "../../src/bench/chat-reads.js";
import { productionReadFence } from "../../src/world-chat/production-reads.js";
import { stageReferenceFrames } from "@arke-studio/contracts";
import { CUT_RANGE_NEEDS_TIMELINE, CUT_RANGE_SCHEMA_VERSION, LOOK_REFERENCES_SCHEMA_VERSION, PRODUCTION_TIMELINE_CARD_SCHEMA_VERSION, SEND_COPY_SCHEMA_VERSION, VIEW_REFERENCES_SCHEMA_VERSION, type ModelWorldChatAction } from "@arke-studio/contracts";
import { GenerationQuotes } from "../../src/world-chat/generation-quotes.js";
import { productionGenerationSource } from "../../src/world-chat/production-generation.js";
import { productionAudioGenerationSource } from "../../src/world-chat/production-audio-generation.js";
import { SHIPPED_MANIFEST } from "../../../providers/src/manifest-data.js";
import type { EnqueueInput } from "../../src/queue/dispatcher.js";
import { imageGenerationSource } from "../../src/world-chat/image-generation.js";
import { ProductionTakeFiling } from "../../src/world-chat/production-take-filing.js";
import { BenchStore, sessionDir, sessionMediaDir } from "../../src/bench/store.js";
import { createProp, addPropState } from "../../src/references/props.js";
import { createSheetFromSentence } from "../../src/sheets/authoring.js";
import { fileArtifact, restoreArtifact, retireArtifact } from "../../src/artifacts/filing.js";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  newId,
  ConversationActionBindingSchema,
  ModelWorldChatActionSchema,
  WorldChatProductionSceneCommandActionSchema,
  isGraphScene,
  orderedShots,
  scoreCoverage,
  sceneSetUps,
  sceneCommandCandidate,
  orderedTrackClips,
  stageShot,
  ulid,
  WORLD_CHAT_SHAPE_EXAMPLES,
  type CandidateGroup,
  type CandidateId,
  type ArkeReadRequirement,
  type ArkeTargetReadPage,
  type ConversationActionCard,
  type ConversationId,
  type Job,
  type HarnessAdapter,
  type MessageId,
  type PlacePlanChange,
  type Take,
  type WorldChangeCandidate,
  type WorldChatContext,
  type WorldChatCheckReceipt,
} from "@arke-studio/contracts";
import { ConversationActionLifecycle, conversationActionDigest } from "../../src/arke-actions/lifecycle.js";
import { ARKE_CLIENT_COMMAND_REGISTRY, worldChatActionDescriptor } from "../../src/arke-actions/registry.js";
import { deity, mythology, river } from "../extensions/mythology.js";
import { sheetLibrary } from "../../src/extensions/sheets.js";
import { acceptDecided, ProposalManager } from "../../src/gate/proposals.js";
import { readEditorRequest } from "../../src/productions/editor-requests.js";
import { createChapter, createEpisode, createProduction, openChapter, reorderScenes, restoreScene, setProductionStyle, updateProductionMetadata } from "../../src/productions/ops.js";
import { castLines, readVoices, setVoicePins } from "../../src/productions/voices.js";
import { addMusicTrack, editMusicTrack, ensureMusicSession, musicRecordFence, readMusicRecord } from "../../src/productions/music.js";
import { bookAuthoringRefusal } from "../../src/world-chat/production-authoring.js";
import { SceneCommandRefused, applySceneCommand } from "../../src/productions/scene-commands.js";
import { acceptCharacterLook, acceptLocationView, commitReferenceRecord, setStyleOverride } from "../../src/references/kit.js";
import { SHOT_PERFORMANCE_SCHEMA_VERSION, SHOT_VIEW_SCHEMA_VERSION, SHOT_WHEREABOUTS_SCHEMA_VERSION } from "../../src/productions/scene-record.js";
import { productionRecord } from "../../src/world-chat/production-record.js";
import { applyProductionSpineCommand } from "../../src/productions/spine.js";
import { recordTakesFromJob } from "../../src/takes/arrival.js";
import { rejectTake } from "../../src/takes/review.js";
import { clearShotFrame } from "../../src/takes/boundary.js";
import { recordUploadedShotFrameTake } from "../../src/takes/drawn-frame.js";
import { applySceneEdits, sceneVersionFor } from "../../src/productions/scene-edits.js";
import { encodePng, solidImage } from "../../src/references/png.js";
import { readKeyArtBrief } from "../../src/references/key-art-references.js";
import { applyTurnBibleEdits, readBible } from "../../src/world/bible.js";
import { WorldStore } from "../../src/world/store.js";
import { readWorldMeta } from "../../src/world/scan.js";
import { GUIDE_THEMES_SCHEMA_VERSION, SUBTITLE_TIMING_SCHEMA_VERSION } from "../../src/world/commit.js";
import {
  currentWorldObservation,
  prepareWorldChatActions,
  worldChatActionAdapters,
  savedStoryProposalPrecondition,
  type WorldChatActionAdapterDeps,
  type WorldChatActionTurn,
} from "../../src/world-chat/actions.js";
import { chapterDraftingBrief } from "../../src/world-chat/chapter-brief.js";
import { projectHumanDecisions } from "../../src/world-chat/human-decisions.js";
import { sequenceTurnActions } from "../../src/world-chat/action-sequencing.js";
import { describeEntryContext } from "../../src/world-chat/entry-context.js";
import { ACTION_GUIDE_ENTRIES, describeAction } from "../../src/world-chat/action-guide.js";
import { parseTurnResult, preparationProblem } from "../../src/world-chat/turn-result.js";
import { applyPlacePlanChange, readPlacePlan } from "../../src/references/place-plan.js";
import { readChanges } from "../../src/world/change-writer.js";
import { WorldQueryServer } from "../../src/harness/world-query.js";
import { WorldChatRetrieval } from "../../src/world-chat/retrieval.js";
import { ConversationImages } from "../../src/world-chat/images.js";
import { QueryLeaseRegistry } from "../../src/world-chat/lease.js";
import { WorldChatAttachmentStore } from "../../src/world-chat/attachments.js";
import { projectWorkspace } from "../../src/world-chat/project.js";
import { foldConversation } from "../../src/world-chat/fold.js";
import { sheetCreationProseFields } from "../../src/world-chat/sheet-card.js";
import { stageWorldChatProductionAuthoredAction } from "../../src/world-chat/production-authoring.js";
import { conversationDir, WorldChatStore } from "../../src/world-chat/store.js";
import { closeOnCleanup } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";
import { assembleStory } from "../productions/assemble.js";
import {
  buildItemsFence,
  artDirectionFence,
  artifactsFence,
  assemblyTargetId,
  bibleFence,
  canonFence,
  chaptersFence,
  episodesFence,
  productionMetadataFence,
  productionsFence,
  referencesFence,
  routingFence,
  sceneFence,
  sceneScriptFence,
  scenesFence,
  seasonFence,
  seriesFence,
  sheetsFence,
  spineFence,
  storyFence,
  takesFence,
  timelineFence,
  voicesFence,
  worldMetadataFence,
  exportsFence,
  jobsFence,
  type ArkeExportReadRecord,
} from "../../src/world-chat/target-reads.js";

const AT = "2026-09-04T12:00:00.000Z";
const NOW = () => AT;
const PRODUCTION = "saltlight";

it("edits one shared place through Production Chat's leased read, model reply and approved cards", async () => {
  const sheetId = "the-vigil", otherProduction = "the-ledger-of-nights", otherWorld = "01ARZ3NDEKTSV4RRFFQ69G5FAW";
  const sets = [{ name: "Chart table", x: 1, z: 2, w: 2, h: 1, d: 1 }];
  const w = await setup({ kind: "production", productionId: PRODUCTION }, {}, async dir => {
    for (const stem of ["04-the-verse-rises", "02-the-tables-say-neap"]) {
      const path = join(dir, "productions", PRODUCTION, "scenes", stem + ".json");
      const scene = JSON.parse(await readFile(path, "utf8"));
      scene.blocking = { version: 1, cast: [], sets: stem.startsWith("04") ? sets : [] };
      await writeFile(path, JSON.stringify(scene));
    }
  });
  const leases = new QueryLeaseRegistry(() => w.store.worldId);
  const retrieval = new WorldChatRetrieval({ leases, getBundle: () => w.store.getBundle(), getIndex: () => null,
    attachments: new WorldChatAttachmentStore(w.store.dir), findAttachment: async () => null });
  const server = new WorldQueryServer(() => w.store);
  await server.start();
  closeOnCleanup(() => server.stop());
  const read = async (sceneId?: string, productionId = PRODUCTION, worldId = w.store.worldId) => {
    const lease = leases.mint({ worldId, conversationId: w.conversationId, runId: newId("run"), productionId: PRODUCTION });
    const receipts: WorldChatCheckReceipt[] = [];
    server.attachLease(lease.token, { retrieval, onReceipt: receipt => receipts.push(receipt) });
    const response = await fetch(server.leasedUrl(lease.token)!, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: {
        name: "get_place_plan", arguments: { productionId, sheetId, ...(sceneId ? { sceneId } : {}) },
      } }) });
    assert.equal(response.status, 200);
    const { result } = await response.json() as { result: { content: { text: string }[]; isError?: boolean } };
    if (result.isError) throw new Error(result.content[0]!.text);
    assert.equal(JSON.parse(result.content[1]!.text).checkReceiptId, receipts[0]!.id);
    return { result: JSON.parse(result.content[0]!.text) as ArkeTargetReadPage, receipt: receipts[0]! };
  };
  const prepare = async (receipt: WorldChatCheckReceipt, change: PlacePlanChange,
    sceneId?: string, productionId = PRODUCTION) => {
    const model = parseTurnResult(JSON.stringify({ reply: "Review this camera position.", candidateOperations: [], groupOperations: [],
      actions: [{ kind: "production-place-plan", productionId, sheetId, ...(sceneId ? { sceneId } : {}), change, checkReceiptIds: [receipt.id] }] }), true);
    assert.ok(model.ok, JSON.stringify(model));
    const one = turn(w.conversationId, w.entryContext, { receipts: [receipt], actions: model.value.actions });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    assert.equal(prepared.length, 1);
    await appendTurn(w.log, one, prepared, receipt.runId);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions.find(card => card.actionId === prepared[0]!.intent.actionId)!;
    assert.equal(card.status, "pending");
    return card;
  };
  const disk = async () => (await readPlacePlan(w.store, sheetId))?.plan;
  const add: PlacePlanChange = { op: "add-position", name: "Door camera", p: [0, 1.5, 3], l: [0, 1, 0], focalMm: 35 };
  const seeded = await read("sc_04");
  assert.deepEqual(seeded.receipt.target, { requirement: "place-plan", id: `${PRODUCTION}:place-plan:${sheetId}:sc_04` });
  assert.equal(seeded.result.complete, true);
  assert.match(JSON.stringify(seeded.result.items), /"state":"uninitialized"/);
  await assert.rejects(read(undefined, otherProduction), /production/);
  await assert.rejects(read(undefined, PRODUCTION, otherWorld), /world/);
  await assert.rejects(prepare(seeded.receipt, add, "sc_04", otherProduction), /production/);
  const card = await prepare(seeded.receipt, add, "sc_04");
  assert.equal(await disk(), undefined, "the model reply and review card leave the plan untouched");
  const wrongWorld = await w.lifecycle.decide({ kind: "conversation-action-decide", worldId: otherWorld,
    conversationId: w.conversationId, actionId: card.actionId, expectedConversationSeq: (await loaded(w.log)).seq,
    expectedStatus: "pending", decision: "approve", requestId: ulid() });
  assert.equal(wrongWorld.reason, "wrong-world");
  assert.equal(await disk(), undefined);
  assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
  const created = (await disk())!;
  assert.deepEqual(created.sets, sets);
  assert.equal(created.positions[0]?.name, "Door camera");
  const n = created.positions[0]!.n;
  await w.store.reload();
  const seenFromOtherScene = await read("sc_02");
  assert.match(JSON.stringify(seenFromOtherScene.result.items), /Door camera/);
  const second = w.store.getBundle().productions.find(production => production.meta.id === PRODUCTION)!.scenes.find(scene => scene.id === "sc_02")!;
  assert.deepEqual(second.blocking?.sets, sets, "the second staged scene inherited the same set");

  const move = await prepare((await read()).receipt, { op: "edit-position", n, p: [3, 2, 1], l: [1, 0, 0], focalMm: 50 });
  assert.equal((await disk())!.positions[0]!.focalMm, 35);
  assert.equal((await decide(w.lifecycle, w.log, move)).status, "completed");
  assert.deepEqual((await disk())!.positions[0]!.p, [3, 2, 1]);
  const rename = await prepare((await read("sc_02")).receipt, { op: "edit-position", n, name: "Port rail" }, "sc_02");
  assert.equal((await decide(w.lifecycle, w.log, rename)).status, "completed");
  assert.match(JSON.stringify((await read("sc_04")).result.items), /Port rail/);
  const superseded = await prepare((await read()).receipt, { op: "remove-position", n });
  await applyPlacePlanChange(w.store, { sheetId, change: { op: "edit-position", n, focalMm: 75 } });
  assert.equal((await decide(w.lifecycle, w.log, superseded)).status, "stale", "a manual camera edit happened after the removal preview");
  assert.equal((await disk())!.positions[0]!.focalMm, 75, "the old approval did not remove the revised camera");
  const remove = await prepare((await read()).receipt, { op: "remove-position", n });
  assert.equal(remove.shown.body.family, "destructive");
  assert.equal((await decide(w.lifecycle, w.log, remove)).status, "completed");
  await w.store.reload();
  assert.deepEqual((await disk())!.positions, []);
  assert.doesNotMatch(JSON.stringify((await read("sc_02")).result.items), /Port rail|Door camera/);
  const completed = [card, move, rename, remove].map(action => action.actionId);
  const actions = (await loaded(w.log)).actions;
  assert.ok(completed.every(id => actions.find(action => action.actionId === id)?.status === "completed"));
  assert.equal(actions.find(action => action.actionId === superseded.actionId)?.status, "stale");
  const history = (await readChanges(join(w.store.dir, "changes.jsonl"))).filter(line => line.path === `references/${sheetId}/plan.json`);
  assert.deepEqual(history.map(line => line.requestId), [card.actionId, move.actionId, rename.actionId, undefined, remove.actionId]);
  assert.equal(new Set(history.map(line => line.commitId)).size, 5, "four approved edits and the manual lens change each committed once");

  // Crash after the native authoring transaction and its cleanup, before the chat receives the outcome.
  const interrupted = await prepare((await read()).receipt, add);
  await w.log.append({ type: "action.decision-recorded", actionId: interrupted.actionId, decision: {
    requestId: ulid(), decision: "approve", actorId: "local-user", expectedConversationSeq: (await loaded(w.log)).seq,
    expectedStatus: "pending", decidedAt: AT,
  } }, { at: AT });
  const approval = (await loaded(w.log)).actions.find(action => action.actionId === interrupted.actionId)!;
  const outcome = await w.adapters.find(adapter => adapter.actionKind === approval.actionKind)!.execute(approval);
  assert.equal(outcome.status, "completed");
  const committed = (await disk())!;
  assert.deepEqual(committed.positions.map(position => position.n), [2]);
  assert.equal(committed.next, 3);
  await assert.rejects(readFile(join(w.store.dir, ".history", "world", "prepared", approval.actionId + ".json")), { code: "ENOENT" });
  await w.store.close();
  const reopened = await WorldStore.open(w.store.dir, { clock: NOW });
  closeOnCleanup(() => reopened.close());
  const recovery = new ConversationActionLifecycle({ worldPath: reopened.dir, worldId: reopened.worldId, now: NOW,
    adapters: worldChatActionAdapters(reopened, new ProposalManager(reopened), NOW) });
  assert.equal((await recovery.recoverConversation(w.conversationId)).reconciled, 1);
  assert.equal((await recovery.recoverConversation(w.conversationId)).reconciled, 0);
  const restored = (await loaded(w.log)).actions.find(action => action.actionId === approval.actionId)!;
  assert.equal(restored.status, "completed");
  assert.deepEqual(restored.receipt, outcome.receipt);
  assert.equal(restored.receipt?.kind, "place-plan");
  assert.equal(restored.receipt?.id, sheetId);
  assert.deepEqual((await readPlacePlan(reopened, sheetId))!.plan, committed);
  const records = (await readChanges(join(reopened.dir, "changes.jsonl"))).filter(line => line.path === `references/${sheetId}/plan.json` && line.requestId === approval.actionId);
  assert.equal(records.length, 1);
});

describe("conversational props", () => {
  it("reports all missing prop reads together, including stale and partial receipts (#1911)", async () => {
    const w = await setup();
    const refs = currentReceipt(w.store, "references"), sheets = currentReceipt(w.store, "sheets");
    refs.observedRevisionOrDigest = "stale";
    sheets.complete = false;
    const action = ModelWorldChatActionSchema.parse({ kind: "prop-authoring",
      change: { operation: "create", name: "Read-check prop", states: ["Intact"] }, checkReceiptIds: [refs.id, sheets.id] });
    const before = w.store.getBundle().props.length;
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle,
      turn(w.conversationId, w.entryContext, { actions: [action], receipts: [refs, sheets] })), error => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /requires a complete current references read/);
      assert.match(error.message, /requires a complete current sheets read/);
      assert.match(error.message, /references read is no longer current/);
      assert.match(error.message, /is an earlier page/);
      return true;
    });
    assert.equal(w.store.getBundle().props.length, before);
  });
  async function prepare(w: Awaited<ReturnType<typeof setup>>, input: Record<string, unknown>, reads: (ArkeReadRequirement | WorldChatCheckReceipt)[]) {
    const receipts = reads.map(read => typeof read === "string" ? currentReceipt(w.store, read) : read);
    const action = ModelWorldChatActionSchema.parse({ ...input, checkReceiptIds: receipts.map(receipt => receipt.id) });
    const one = turn(w.conversationId, w.entryContext, { actions: [action], receipts });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    await appendTurn(w.log, one, prepared);
    await bindAll(w.lifecycle, prepared);
    return (await loaded(w.log)).actions.find(card => card.actionId === prepared[0]!.intent.actionId)!;
  }
  it("creates exact states only on approval and keeps identities on rename and replay", async () => {
    const w = await setup();
    const denied = await prepare(w, { kind: "prop-authoring", change: { operation: "create", name: "Denied sword", states: ["Whole"] } }, ["references", "sheets"]);
    assert.equal((await decide(w.lifecycle, w.log, denied, "deny")).status, "denied");
    assert.equal(w.store.getBundle().props.length, 0);
    const card = await prepare(w, { kind: "prop-authoring", change: { operation: "create", name: "Tide sword", states: ["Intact", "Broken"] } }, ["references", "sheets"]);
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    const prop = w.store.getBundle().props[0]!;
    assert.deepEqual(prop.states.map(state => state.name), ["Intact", "Broken"]);
    await decide(w.lifecycle, w.log, card);
    assert.equal(w.store.getBundle().props.length, 1);
    const rename = await prepare(w, { kind: "prop-authoring", change: { operation: "rename-state", propId: prop.id, stateId: prop.states[0]!.id, name: "Restored" } }, ["references", "sheets"]);
    assert.equal((await decide(w.lifecycle, w.log, rename)).status, "completed");
    assert.equal(w.store.getBundle().props[0]!.states[0]!.id, prop.states[0]!.id);
    assert.equal(w.store.getBundle().props[0]!.states[0]!.name, "Restored");
    const stale = await prepare(w, { kind: "prop-authoring", change: { operation: "add-state", propId: prop.id, name: "Glowing" } }, ["references", "sheets"]);
    await addPropState(w.store, prop.id, "Faded");
    assert.equal((await decide(w.lifecycle, w.log, stale)).status, "stale");
    assert.ok(!w.store.getBundle().props[0]!.states.some(state => state.name === "Glowing"));
  });
  it("shows the uploaded image and atomically accepts its exact state with an artifact link", async () => {
    const w = await setup();
    const prop = (await createProp(w.store, "Tide sword"))!;
    const state = (await addPropState(w.store, prop.id, "Intact"))!;
    const source = join(w.store.dir, "sword.png");
    await writeFile(source, encodePng(solidImage(4, 4, [12, 34, 56, 255])));
    await fileArtifact(w.store, { sourcePath: source });
    const artifact = w.store.getBundle().artifacts.find(artifact => artifact.file === "sword.png")!;
    const card = await prepare(w, { kind: "prop-reference", propId: prop.id, stateId: state.id, artifactId: artifact.id }, ["references", "artifacts"]);
    assert.equal(card.shown.body.family, "take-review");
    assert.ok("mediaPath" in card.shown.body && card.shown.body.mediaPath?.includes(artifact.file));
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    await decide(w.lifecycle, w.log, card);
    assert.equal(w.store.getBundle().referenceTakes.length, 1);
    assert.equal(w.store.getBundle().props[0]!.states[0]!.reference?.sourceTakeId, w.store.getBundle().referenceTakes[0]!.id);
    assert.deepEqual(w.store.getBundle().artifacts.find(one => one.id === artifact.id)!.links, [prop.id]);
  });
  it("uses complete exact prop/image receipts without granting them inventory-wide authority", async () => {
    const w = await setup(), prop = (await createProp(w.store, "Scoped ledger"))!, state = (await addPropState(w.store, prop.id, "Closed"))!;
    const other = (await createProp(w.store, "Other lantern"))!;
    const source = join(w.store.dir, "ledger.png"); await writeFile(source, encodePng(solidImage(4, 4, [12, 34, 56, 255])));
    await fileArtifact(w.store, { sourcePath: source });
    const artifact = w.store.getBundle().artifacts.find(item => item.file === "ledger.png")!;
    const input = { kind: "prop-reference", propId: prop.id, stateId: state.id, artifactId: artifact.id };
    const refs = currentReceipt(w.store, "references", `prop:${prop.id}`), image = currentReceipt(w.store, "artifacts", `artifact:${artifact.id}`);
    await assert.rejects(prepare(w, input, [currentReceipt(w.store, "references", `prop:${other.id}`), image]), /scoped inventory read/);
    await assert.rejects(prepare(w, input, [refs, currentReceipt(w.store, "artifacts", `artifact:${newId("ar")}`)]), /scoped inventory read/);
    await assert.rejects(prepare(w, input, [{ ...refs, complete: false }, image]), /earlier page|complete current/);
    await assert.rejects(prepare(w, { kind: "prop-authoring", change: { operation: "create", name: "Unsafe shortcut", states: [] } },
      [refs, "sheets"]), /scoped inventory read/);
    const card = await prepare(w, input, [refs, image]);
    await addPropState(w.store, other.id, "Lit");
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed", "unrelated inventory edits do not stale the exact binding");
    const replacement = await prepare(w, { ...input, replace: true }, [currentReceipt(w.store, "references", `prop:${prop.id}`), currentReceipt(w.store, "artifacts", `artifact:${artifact.id}`)]);
    await addPropState(w.store, prop.id, "Open");
    assert.equal((await decide(w.lifecycle, w.log, replacement)).status, "stale", "the reviewed prop remains fenced");
    assert.equal(w.store.getBundle().referenceTakes.length, 1);
  });
});

/**
 * A look or a place picture from one kit's read (issue 3295, SPEC-041 R-117..R-119). In the owner's
 * world the reference library had passed 1,300 rows twenty at a time; every look and location view
 * needed a complete read of all of it in one turn, and Arke could put up none of the five looks and
 * nine place pictures it had prepared for the film's next chapter. Here a third character holds
 * the bulk.
 */
describe("a look or a place picture from one kit's read (issue 3295)", () => {
  const look = (prompt: string, count = 1) => ({ kind: "reference-generation", modelId: "test-image",
    request: { operation: "character-looks", sheetId: "maren-kest", lookKind: "costume", mode: "stay-close", prompt, count } });

  /** The fixture world, with `previews` waiting on a third character's kit to make the library long. */
  async function library(previews = 0) {
    let queued = 0;
    const deps: WorldChatActionAdapterDeps = {};
    const png = encodePng(solidImage(2, 2, [90, 60, 30, 255]));
    const w = await setup({ kind: "world" }, deps, previews === 0 ? undefined : async dir => {
      const folder = join(dir, "references", "bray-half-hitch", "candidates");
      await mkdir(folder, { recursive: true });
      for (let n = 0; n < previews; n += 100) {
        await Promise.all(Array.from({ length: Math.min(100, previews - n) }, (_, k) => writeFile(join(folder, `preview-${String(n + k).padStart(4, "0")}.png`), png)));
      }
    });
    Object.assign(deps, { generationQuotes: new GenerationQuotes(w.store, imageGenerationSource(w.store, {
      manifest: { manifestVersion: 1, generated: "2026-09-04", models: [{ id: "test-image", provider: "fal", capability: "image", displayName: "Test Image",
        accepts: { referenceImages: 4, startFrame: false, endFrame: false }, limits: {}, pricing: { kind: "perImage", microUsdPerImage: 40_000 } }] },
      settings: async () => null, freeze: input => input,
    }), { enqueue: async () => { queued++; }, jobs: () => [] }) });
    const leases = new QueryLeaseRegistry(() => w.store.worldId);
    const lease = leases.mint({ worldId: w.store.worldId, conversationId: w.conversationId, runId: newId("run"), allowedAttachmentIds: [] });
    const retrieval = new WorldChatRetrieval({ leases, getBundle: () => w.store.getBundle(), getIndex: () => null,
      attachments: new WorldChatAttachmentStore(w.store.dir), findAttachment: async () => null });
    /** Every page of a read, as Arke follows it: the final receipt and how many pages it took. */
    const read = async (tool: string, args: Record<string, unknown> = {}) => {
      let outcome = await retrieval.call(lease.token, tool, args), pages = 1;
      while (outcome.receipt.nextCursor) {
        outcome = await retrieval.call(lease.token, tool, { ...args, cursor: outcome.receipt.nextCursor });
        pages++;
      }
      return { receipt: outcome.receipt, pages };
    };
    const firstPage = async (tool: string, args: Record<string, unknown> = {}) => (await retrieval.call(lease.token, tool, args)).result as ArkeTargetReadPage;
    const intents = (action: Record<string, unknown>, receipts: WorldChatCheckReceipt[]) => prepareWorldChatActions(w.store, w.lifecycle,
      turn(w.conversationId, w.entryContext, { receipts, actions: [ModelWorldChatActionSchema.parse({ ...action, checkReceiptIds: receipts.map(receipt => receipt.id) })] }), deps);
    const prepare = async (action: Record<string, unknown>, receipts: WorldChatCheckReceipt[]) => {
      const one = turn(w.conversationId, w.entryContext, { receipts, actions: [ModelWorldChatActionSchema.parse({ ...action, checkReceiptIds: receipts.map(receipt => receipt.id) })] });
      const prepared = prepareWorldChatActions(w.store, w.lifecycle, one, deps);
      await appendTurn(w.log, one, prepared);
      await bindAll(w.lifecycle, prepared);
      return (await loaded(w.log)).actions.find(card => card.actionId === prepared[0]!.intent.actionId)!;
    };
    return { ...w, read, firstPage, intents, prepare, queued: () => queued };
  }

  it("puts up a look and a location view citing only that kit's read, in a library of more than a thousand rows", async () => {
    const w = await library(1_100);
    assert.ok((await w.firstPage("list_references", { limit: 20 })).total > 1_000, "the whole library runs past a thousand rows");
    const [sheets, art] = [(await w.read("list_sheets")).receipt, (await w.read("get_art_direction")).receipt];

    const kit = await w.read("list_references", { sheetId: "maren-kest", limit: 20 });
    assert.deepEqual(kit.receipt.target, { requirement: "references", id: "sheet:maren-kest" });
    assert.equal(kit.pages, 1, "one kit is one page here, where the library is more than fifty");
    const card = await w.prepare(look("A cream-gold evening dress for the kitchen.", 2), [kit.receipt, sheets, art]);
    assert.equal(card.shown.body.family, "generation");
    assert.deepEqual(card.baseObservations.find(observation => observation.requirement === "references")?.target, "sheet:maren-kest");
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "queued");
    assert.equal(w.queued(), 2);

    // A place with no kit yet reads as empty, and that complete read covers its first view.
    const place = await w.read("list_references", { sheetId: "the-saltmarket" });
    assert.equal(place.receipt.status, "empty");
    assert.equal(place.receipt.complete, true);
    const view = await w.prepare({ kind: "reference-generation", modelId: "test-image",
      request: { operation: "location-view", sheetId: "the-saltmarket", name: "Establishing view", count: 1, establishing: true } }, [place.receipt, sheets, art]);
    assert.equal((await decide(w.lifecycle, w.log, view)).status, "queued");
    assert.equal(w.queued(), 3);
  });

  it("lets one kit's read stand for that kit alone", async () => {
    const w = await library();
    const [sheets, art] = [(await w.read("list_sheets")).receipt, (await w.read("get_art_direction")).receipt];
    const [maren, chorister] = [(await w.read("list_references", { sheetId: "maren-kest" })).receipt, (await w.read("list_references", { sheetId: "the-chorister" })).receipt];
    assert.throws(() => w.intents(look("A dark wrapper."), [chorister, sheets, art]),
      /does not cover the kit this action changes\. Read list_references with sheetId maren-kest, or the complete inventory/);
    assert.throws(() => w.intents({ kind: "reference-style", sheetId: "the-chorister", style: "Ink and wash" }, [maren, sheets, art]),
      /Read list_references with sheetId the-chorister/);
    // A world picture and a prop are no kit's, so a kit's read never stands for the library there.
    assert.throws(() => w.intents({ kind: "image-generation", modelId: "test-image", request: { operation: "world-image", count: 1 } },
      [currentReceipt(w.store, "world-metadata"), sheets, art, maren]), /covers one kit, prop or image, not this action\. Read the complete inventory/);
    assert.throws(() => w.intents({ kind: "prop-authoring", change: { operation: "create", name: "Kitchen knife", states: [] } }, [maren, sheets]),
      /covers one kit, prop or image, not this action/);
    // A review's kit is its take's sheet's.
    const take: Take = { id: newId("tk") as Take["id"], coversShots: [], kind: "main-photo", reference: { sheetId: "the-chorister" }, provider: "user", model: "upload",
      provenance: { canonRevision: 104, sheets: { "the-chorister": 1 } }, references: [], params: {}, cost: { estimatedMicroUsd: 0, actualMicroUsd: 0 },
      dispatchedAt: AT, completedAt: AT, media: "photo.png" };
    w.store.getBundle().referenceTakes.push(take);
    const choristerNow = (await w.read("list_references", { sheetId: "the-chorister" })).receipt;
    const review = { kind: "reference-review", takeId: take.id, decision: "reject", field: "Look" };
    assert.throws(() => w.intents(review, [maren, sheets]), /Read list_references with sheetId the-chorister/);
    assert.equal(w.intents(review, [choristerNow, sheets]).length, 1);
    // A main photo drawn from another sheet's take reads that kit too: the whole library, then.
    const photo = { kind: "reference-generation", modelId: "test-image",
      request: { operation: "main-photo", sheetId: "maren-kest", prompt: "Salt-lit portrait", count: 1, identityReferenceIds: [take.id] } };
    assert.throws(() => w.intents(photo, [maren, sheets, art]), /covers one kit, prop or image, not this action\. Read the complete inventory/);
    assert.equal(w.intents(photo, [currentReceipt(w.store, "references"), sheets, art]).length, 1);
  });

  it("goes stale when its own kit changes, never when another kit does, and still takes the whole library's read", async () => {
    const w = await library();
    const [sheets, art] = [(await w.read("list_sheets")).receipt, (await w.read("get_art_direction")).receipt];
    const kit = async () => (await w.read("list_references", { sheetId: "maren-kest" })).receipt;

    const first = await w.prepare(look("A cream-gold evening dress."), [await kit(), sheets, art]);
    await setStyleOverride(w.store, "the-chorister", "Ink and wash");
    assert.equal((await decide(w.lifecycle, w.log, first)).status, "queued", "another kit's change leaves this card current");

    const second = await w.prepare(look("A dark wrapper."), [await kit(), sheets, art]);
    await setStyleOverride(w.store, "maren-kest", "Ink and wash");
    const stale = await decide(w.lifecycle, w.log, second);
    assert.equal(stale.status, "stale", "a change to the kit it read refuses it");
    assert.equal(w.queued(), 1);

    const whole = await w.prepare(look("A linen apron."), [currentReceipt(w.store, "references"), sheets, art]);
    assert.equal(whole.baseObservations.find(observation => observation.requirement === "references")?.target, w.store.worldId);
    assert.equal((await decide(w.lifecycle, w.log, whole)).status, "queued", "the whole library's read is still accepted");
    assert.equal(w.queued(), 2);
  });

  // The guide and the check are two lists; a kind told to read one kit must be one that accepts it.
  it("accepts one kit's read for every action the guide names it for", async () => {
    const w = await library();
    const [sheets, art] = [(await w.read("list_sheets")).receipt, (await w.read("get_art_direction")).receipt];
    const examples = WORLD_CHAT_SHAPE_EXAMPLES.worldActions as Record<string, Record<string, unknown>>;
    const reviewed = examples["reference-review"]!["takeId"] as Take["id"];
    w.store.getBundle().referenceTakes.push({ id: reviewed, coversShots: [], kind: "look", reference: { sheetId: "maren-kest" }, provider: "fal", model: "test-image",
      provenance: { canonRevision: 104, sheets: { "maren-kest": 4 } }, references: [], params: {}, cost: { estimatedMicroUsd: 0, actualMicroUsd: 0 }, dispatchedAt: AT, media: "look.png" });
    const kinds = ACTION_GUIDE_ENTRIES.map(entry => entry.kind).filter(kind => /with sheetId set to/.test(describeAction(kind)?.readInstructions ?? ""));
    assert.equal(kinds.length, 8);
    for (const kind of kinds) {
      const example = examples[kind]!;
      const sheetId = kind === "reference-review" ? "maren-kest" : ((example["request"] ?? example["change"] ?? example) as { sheetId: string }).sheetId;
      const kit = (await w.read("list_references", { sheetId })).receipt;
      assert.equal(w.intents(example, [kit, sheets, art]).length, 1, `${kind} takes the ${sheetId} kit's read`);
    }
  });

  it("covers a kit's other cards: its style and a tile it locks", async () => {
    const w = await library();
    const [sheets, art] = [(await w.read("list_sheets")).receipt, (await w.read("get_art_direction")).receipt];
    const kit = async () => (await w.read("list_references", { sheetId: "maren-kest" })).receipt;
    const style = await w.prepare({ kind: "reference-style", sheetId: "maren-kest", style: "Ink and wash" }, [await kit(), sheets, art]);
    assert.equal((await decide(w.lifecycle, w.log, style)).status, "completed");
    const lock = await w.prepare({ kind: "reference-tile-lock", sheetId: "maren-kest", angle: "body-full" }, [await kit(), sheets]);
    assert.equal((await decide(w.lifecycle, w.log, lock)).status, "completed");
    const tiles = w.store.getBundle().referenceKits.find(entry => entry.sheetId === "maren-kest")!;
    assert.equal(tiles.styleOverride, "Ink and wash");
    assert.equal(tiles.tiles.find(tile => tile.angle === "body-full")?.status, "locked");
  });

  // A view that names another kit's picture reads that kit beside its own (issue 3456). Each
  // kit's read stands for that kit, a refusal names the read that is missing, and the world's
  // schema rises with the first card that carries the names and with no other.
  it("lets a view borrow a picture from a kit it has read, and from no other", async () => {
    const w = await library();
    const [sheets, art] = [(await w.read("list_sheets")).receipt, (await w.read("get_art_direction")).receipt];
    const kit = async (sheetId: string) => (await w.read("list_references", { sheetId })).receipt;
    const [market, maren, chorister] = [await kit("the-saltmarket"), await kit("maren-kest"), await kit("the-chorister")];
    const view = (references?: Array<{ file: string; gives: string }>) => ({ kind: "reference-generation", modelId: "test-image",
      request: { operation: "location-view", sheetId: "the-saltmarket", name: "Establishing view", count: 1, establishing: true, ...(references ? { references } : {}) } });
    const face = [{ file: "references/maren-kest/head-front.png", gives: "who keeps the stall" }];

    assert.throws(() => w.intents(view(face), [market, sheets, art]),
      /names a picture of maren-kest, whose kit is not read\. Read list_references with sheetId maren-kest, or the complete inventory/);
    assert.throws(() => w.intents(view(face), [maren, sheets, art]), /This view's own kit is not read\. Read list_references with sheetId the-saltmarket/);
    assert.throws(() => w.intents(view(face), [market, maren, chorister, sheets, art]), /does not cover the kit this action changes/, "a kit it names no picture from is still no part of it");
    assert.equal(w.intents(view(face), [currentReceipt(w.store, "references"), sheets, art]).length, 1, "the whole library's read covers both");
    // A view that names none is held as it was: its own kit's read, and no other's beside it.
    assert.equal(w.intents(view(), [market, sheets, art]).length, 1);
    assert.throws(() => w.intents(view(), [market, maren, sheets, art]), /does not cover the kit this action changes/);

    await w.prepare(view(), [market, sheets, art]);
    assert.ok(w.store.getBundle().meta.schemaVersion < VIEW_REFERENCES_SCHEMA_VERSION, "a view that names none raises nothing");
    const card = await w.prepare(view(face), [await kit("the-saltmarket"), await kit("maren-kest"), sheets, art]);
    assert.equal(w.store.getBundle().meta.schemaVersion, VIEW_REFERENCES_SCHEMA_VERSION, "a build before the names would refuse the card's record");
    assert.deepEqual(card.baseObservations.filter(observation => observation.requirement === "references").map(observation => observation.target).sort(), ["sheet:maren-kest", "sheet:the-saltmarket"]);
    assert.ok(card.shown.body.family === "generation");
    assert.deepEqual(card.shown.body.references.map(reference => reference.role), ["borrowed · who keeps the stall"]);
    assert.ok(card.shown.body.prompt.endsWith(" The reference picture is not this place: use it only for who keeps the stall."));
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "queued");
    assert.equal(w.queued(), 1);

    const second = await w.prepare(view(face), [await kit("the-saltmarket"), await kit("maren-kest"), sheets, art]);
    await setStyleOverride(w.store, "maren-kest", "Ink and wash");
    assert.equal((await decide(w.lifecycle, w.log, second)).status, "stale", "a change to the kit it borrowed from refuses it");
    assert.equal(w.queued(), 1);
  });

  // Asked for one costume, Arke could not finish the read a look card cites: the character's kit
  // held 401 entries, each look take with its whole prompt (issue 3464). The brief read of a kit of
  // four hundred such takes is a few pages, stands for the kit, and the card says what the look
  // will be drawn from; a card citing no read of the kit is refused as it was.
  it("puts up a look citing the brief read of a kit of four hundred long takes, and says what it is drawn from", async () => {
    const w = await library();
    const [sheets, art] = [(await w.read("list_sheets")).receipt, (await w.read("get_art_direction")).receipt];
    const long = "Tide-caller of the salt quarter, who keeps the bells and reads the weather off the slack water. ".repeat(40);
    for (let n = 0; n < 400; n++) {
      w.store.getBundle().referenceTakes.push({ id: newId("tk") as Take["id"], coversShots: [], kind: "look", reference: { sheetId: "maren-kest" }, provider: "fal", model: "test-image",
        provenance: { canonRevision: 104, sheets: { "maren-kest": 4 } }, prompt: long, references: ["references/maren-kest/head-front.png"], params: { prompt: long, lookPrompt: `Coat ${n}` },
        cost: { estimatedMicroUsd: 40_000, actualMicroUsd: 40_000 }, dispatchedAt: AT, media: "look.png" });
    }
    assert.ok((await w.firstPage("list_references", { sheetId: "maren-kest", limit: 20 })).total > 1_000, "the whole kit runs to a thousand rows and more");
    const brief = await w.read("list_references", { sheetId: "maren-kest", detail: "brief", limit: 20 });
    assert.ok(brief.pages <= 8, `the brief read took ${brief.pages} pages`);
    assert.deepEqual(brief.receipt.target, { requirement: "references", id: "sheet:maren-kest" });

    assert.throws(() => w.intents(look("A dark wrapper."), [sheets, art]), /A reference-generation action requires a complete current references read/);
    const card = await w.prepare(look("A cream-gold evening dress.", 2), [brief.receipt, sheets, art]);
    assert.ok(card.shown.body.family === "generation");
    assert.deepEqual(card.shown.body.options!.slice(0, 2), [
      { label: "Drawn from", value: "Main photo (the face)" },
      { label: "Stay close", value: "to the face in the main photo" },
    ]);
    assert.ok(w.store.getBundle().meta.schemaVersion < LOOK_REFERENCES_SCHEMA_VERSION, "a look that names none raises nothing");
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "queued");
    assert.equal(w.queued(), 2);
  });

  // A look names pictures to be drawn from as a view does (issue 3464): one of its own kit's needs
  // no other read, one of another kit's reads that kit too, and the world's schema rises with the
  // first card that carries the names.
  it("lets a look name pictures from its own kit and from a kit it has read", async () => {
    const w = await library();
    const [sheets, art] = [(await w.read("list_sheets")).receipt, (await w.read("get_art_direction")).receipt];
    const market = w.store.getBundle().sheets.find(sheet => sheet.id === "the-saltmarket")!;
    const takeId = "tk_01J8E0000000000000000000V2" as const, file = `takes/${takeId}/view.png`;
    await mkdir(join(w.store.dir, "references", "the-saltmarket", "takes", takeId), { recursive: true });
    await writeFile(join(w.store.dir, "references", "the-saltmarket", file), Buffer.from(encodePng(solidImage(64, 36, [80, 60, 120, 255]))));
    await acceptLocationView(w.store, market, { id: "lv_1", name: "Establishing", file, takeId, sheetVersion: market.version, artDirectionVersion: w.store.getBundle().artDirection.version });
    await w.store.reload();
    const kit = async (sheetId: string) => (await w.read("list_references", { sheetId, detail: "brief" })).receipt;
    const named = (references: Array<{ file: string; gives: string }>) => ({ kind: "reference-generation", modelId: "test-image",
      request: { operation: "character-looks", sheetId: "maren-kest", lookKind: "costume", mode: "push-it", prompt: "A market coat", count: 1, references } });
    const boots = { file: "references/maren-kest/body-full.png", gives: "the boots" };
    const light = { file: `references/the-saltmarket/${file}`, gives: "the light of the market" };

    const [maren, saltmarket] = [await kit("maren-kest"), await kit("the-saltmarket")];
    assert.equal(w.intents(named([boots]), [maren, sheets, art]).length, 1, "a picture of its own kit needs no other read");
    assert.throws(() => w.intents(named([boots, light]), [maren, sheets, art]),
      /This look names a picture of the-saltmarket, whose kit is not read\. Read list_references with sheetId the-saltmarket, or the complete inventory/);
    assert.throws(() => w.intents(named([light]), [saltmarket, sheets, art]), /This look's own kit is not read\. Read list_references with sheetId maren-kest/);

    const card = await w.prepare(named([boots, light]), [await kit("maren-kest"), await kit("the-saltmarket"), sheets, art]);
    assert.equal(w.store.getBundle().meta.schemaVersion, LOOK_REFERENCES_SCHEMA_VERSION, "a build before the names would refuse the card's record");
    assert.ok(card.shown.body.family === "generation");
    assert.deepEqual(card.shown.body.references.map(reference => reference.role), ["identity", "borrowed · the boots", "borrowed · the light of the market"]);
    assert.ok(card.shown.body.prompt.includes("A market coat. Use the first reference picture for the face. Use the second reference picture only for the boots. Use the third reference picture only for the light of the market. Push the styling"));
    assert.deepEqual(card.shown.body.options!.slice(0, 2), [
      { label: "Drawn from", value: "Main photo (the face); Maren Kest · body-full (the boots); The Saltmarket · Establishing (the light of the market)" },
      { label: "Push it", value: "the styling, keeping the face in the main photo" },
    ]);
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "queued");
    assert.equal(w.queued(), 1);
  });
});

/**
 * A video card from one scene's takes (issue 3380, SPEC-041 R-129..R-131). In the owner's film every
 * take, review and choice was one read of 805 rows, past what a turn could read, and every card that
 * makes, files or clears a take waited on it: Arke could put up no video card at all. Here another
 * scene holds the bulk.
 */
describe("a video card from one scene's takes (issue 3380)", () => {
  const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
  const png = encodePng(solidImage(2, 2, [40, 60, 90, 255]));
  const clip = (shotId: string): Record<string, unknown> => ({ kind: "production-take-generation", productionId: PRODUCTION, sceneId: "sc_04",
    target: { kind: "shot", shotId }, mode: "video", instruction: "Keep the bell's reflection steady." });
  const board = { kind: "production-take-generation", productionId: PRODUCTION, sceneId: "sc_04",
    target: { kind: "board", memberShotIds: ["sh_12", "sh_13"] }, mode: "video" };

  /** The fixture world, with `bulk` long takes for another scene's shot written before the store first scans it. */
  async function film(bulk = 0) {
    let queued = 0;
    const deps: WorldChatActionAdapterDeps = {};
    const w = await setup(context, deps, bulk === 0 ? undefined : async dir => {
      for (let n = 0; n < bulk; n++) {
        const id = newId("tk"), folder = join(dir, "productions", PRODUCTION, "takes", id);
        await mkdir(folder, { recursive: true });
        await writeFile(join(folder, "take.json"), JSON.stringify({ id, coversShots: ["sh_20"], kind: "clip", provider: "fal", model: "test-video",
          provenance: { canonRevision: 1, sheets: {} }, prompt: "The tide comes in over the slack water, and the bell rings under it. ".repeat(30),
          references: [], params: {}, cost: { estimatedMicroUsd: 0, actualMicroUsd: 0 }, dispatchedAt: AT, media: "clip.mp4" }));
      }
    });
    Object.assign(deps, { productionGenerationQuotes: quotedProduction(w.store, () => { queued++; }) });
    const leases = new QueryLeaseRegistry(() => w.store.worldId);
    const lease = leases.mint({ worldId: w.store.worldId, conversationId: w.conversationId, runId: newId("run"), allowedAttachmentIds: [] });
    const retrieval = new WorldChatRetrieval({ leases, getBundle: () => w.store.getBundle(), getIndex: () => null,
      attachments: new WorldChatAttachmentStore(w.store.dir), findAttachment: async () => null });
    /** Every page of a read, as Arke follows it: the final receipt and how many pages it took. */
    const read = async (args: Record<string, unknown>) => {
      let outcome = await retrieval.call(lease.token, "list_takes", { productionId: PRODUCTION, ...args }), pages = 1;
      while (outcome.receipt.nextCursor) {
        outcome = await retrieval.call(lease.token, "list_takes", { productionId: PRODUCTION, ...args, cursor: outcome.receipt.nextCursor });
        pages++;
      }
      return { receipt: outcome.receipt, pages };
    };
    const takes = async (args: Record<string, unknown> = {}) => (await read(args)).receipt;
    const firstPage = async () => (await retrieval.call(lease.token, "list_takes", { productionId: PRODUCTION, limit: 20 })).result as ArkeTargetReadPage;
    const scene = () => currentReceipt(w.store, "scenes", `${PRODUCTION}:sc_04`);
    const intents = (action: Record<string, unknown>, receipts: WorldChatCheckReceipt[]) => prepareWorldChatActions(w.store, w.lifecycle,
      turn(w.conversationId, w.entryContext, { receipts, actions: [ModelWorldChatActionSchema.parse({ ...action, checkReceiptIds: receipts.map(receipt => receipt.id) })] }), deps);
    const prepare = async (action: Record<string, unknown>, receipts: WorldChatCheckReceipt[]) => {
      const one = turn(w.conversationId, w.entryContext, { receipts, actions: [ModelWorldChatActionSchema.parse({ ...action, checkReceiptIds: receipts.map(receipt => receipt.id) })] });
      const prepared = prepareWorldChatActions(w.store, w.lifecycle, one, deps);
      await appendTurn(w.log, one, prepared);
      await bindAll(w.lifecycle, prepared);
      return (await loaded(w.log)).actions.find(card => card.actionId === prepared[0]!.intent.actionId)!;
    };
    return { ...w, read, takes, firstPage, scene, intents, prepare, queued: () => queued };
  }

  it("puts up a clip and a board citing only the scene's takes, in a production of many pages", async () => {
    const w = await film(300);
    const first = await w.firstPage();
    assert.ok(first.total > 300 && first.nextCursor !== null, "the production's take list runs to many pages");
    const own = await w.read({ sceneId: "sc_04", limit: 20 });
    assert.deepEqual(own.receipt.target, { requirement: "takes", id: `${PRODUCTION}:sc_04` });
    assert.equal(own.pages, 1, "one scene is one page here");
    const card = await w.prepare(board, [w.scene(), own.receipt]);
    assert.equal(card.shown.body.family, "generation");
    assert.equal(card.baseObservations.find(observation => observation.requirement === "takes")?.target, `${PRODUCTION}:sc_04`);
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "queued");
    // A clip of one shot reads nothing of the takes but that shot's.
    const shot = await w.takes({ shotId: "sh_12" });
    assert.equal((await decide(w.lifecycle, w.log, await w.prepare(clip("sh_12"), [w.scene(), shot]))).status, "queued");
    assert.equal(w.queued(), 2);
  });

  it("lets a scene's or a shot's read stand only where it covers everything the card reads of the takes", async () => {
    const w = await film();
    const [scene, other, shot, neighbour] = [await w.takes({ sceneId: "sc_04" }), await w.takes({ sceneId: "sc_06" }), await w.takes({ shotId: "sh_12" }), await w.takes({ shotId: "sh_13" })];
    const wanted = (shotId?: string) => new RegExp(`requires a complete current takes read: list_takes for ${PRODUCTION} with sceneId sc_04${shotId ? ` or with shotId ${shotId}` : ""}, or for the whole production`);
    assert.throws(() => w.intents(clip("sh_12"), [w.scene(), other]), wanted("sh_12"));
    assert.throws(() => w.intents(clip("sh_12"), [w.scene(), neighbour]), wanted("sh_12"));
    // A board packs every shot of its scene, and an accept seeds the next shot: one shot's read is not enough.
    assert.throws(() => w.intents(board, [w.scene(), shot]), wanted());
    assert.throws(() => w.intents({ kind: "production-take-file", productionId: PRODUCTION, sceneId: "sc_04", shotId: "sh_12",
      sessionId: newId("sess"), takeId: newId("tk") }, [w.scene(), shot]), wanted());
    for (const action of [{ kind: "production-frame-run-start", productionId: PRODUCTION, sceneId: "sc_04", mode: "per-shot", scope: "missing", shotId: "sh_12" },
      { kind: "production-scene-dispatch", productionId: PRODUCTION, sceneId: "sc_04", mode: "per-shot", policy: "review-gated" }]) {
      assert.throws(() => w.intents(action, [w.scene(), shot]), wanted(), action.kind);
      assert.equal(w.intents(action, [w.scene(), scene]).length, 1, action.kind);
    }
    for (const kind of ["production-shot-frame-clear", "production-take-import"]) {
      const action = { kind, productionId: PRODUCTION, sceneId: "sc_04", shotId: "sh_12" };
      assert.equal(w.intents(action, [w.scene(), shot]).length, 1, kind);
      assert.throws(() => w.intents(action, [w.scene(), neighbour]), wanted("sh_12"), kind);
    }
    // A card outside the group keeps the production's read, and a narrower one is only context there.
    const chosen = w.store.getBundle().productions.find(production => production.meta.id === PRODUCTION)!.selections["sh_12"]!.acceptedTakeId!;
    const compile = { kind: "production-board-compile", productionId: PRODUCTION, sceneId: "sc_04" };
    const artifacts = currentReceipt(w.store, "artifacts");
    assert.throws(() => w.intents(compile, [w.scene(), scene, artifacts]), /A production-board-compile action requires a complete current takes read\./);
    assert.throws(() => w.intents(compile, [w.scene(), shot, artifacts]), /A production-board-compile action requires a complete current takes read\./);
    assert.equal(w.intents(compile, [w.scene(), await w.takes(), shot, artifacts]).length, 1);
    assert.throws(() => w.intents({ kind: "voice-clip-review", productionId: PRODUCTION, takeId: chosen, review: { decision: "reject", citation: { sheet: "maren-kest", field: "Voice" } } },
      [shot, currentReceipt(w.store, "sheets")]), /A voice-clip-review action requires a complete current takes read\./);
  });

  // A review and a trim are the first cards a film needs once its clips exist. They name a take and
  // a shot, and stand on the scene that holds the shot, or on the shot alone where nothing beside it
  // is read: a trim, a rejection, a still's acceptance. Accepting a clip seeds the next shot.
  it("reviews and trims a take from the scene's read, and from the shot's where nothing beside the shot is read", async () => {
    const w = await film();
    const production = () => w.store.getBundle().productions.find(candidate => candidate.meta.id === PRODUCTION)!;
    const shot = (shotId: string) => w.takes({ shotId }), scene = (sceneId: string) => w.takes({ sceneId });
    const wanted = (shotId?: string) => new RegExp(`requires a complete current takes read: list_takes for ${PRODUCTION} with sceneId sc_04${shotId ? ` or with shotId ${shotId}` : ""}, or for the whole production`);
    /** A card refused on one read, which is taken before the refusal is asked for. */
    const refused = async (action: Record<string, unknown>, read: Promise<WorldChatCheckReceipt>, says: RegExp) => {
      const receipt = await read;
      assert.throws(() => w.intents(action, [receipt]), says);
    };
    const [still, rejected, chosen, neighbours] = ["tk_01J8A0000000000000000000A1", "tk_01J8C0000000000000000000C3", "tk_01J8F0000000000000000000B2", "tk_01J8D0000000000000000000D4"];
    const citation = { sheet: "maren-kest", field: "Look" };

    // A trim reads the shot's choice, the take it names and that take's length.
    const trim = { kind: "production-take-trim", productionId: PRODUCTION, shotId: "sh_12", takeId: chosen, trimInSec: 0.5 };
    await refused(trim, shot("sh_13"), wanted("sh_12"));
    await refused(trim, scene("sc_06"), wanted("sh_12"));
    assert.equal(w.intents(trim, [await scene("sc_04")]).length, 1);
    assert.equal((await decide(w.lifecycle, w.log, await w.prepare(trim, [await shot("sh_12")]))).status, "completed");
    assert.equal(production().selections["sh_12"]!.trimInSec, 0.5);

    // A rejection appends a review, and its card shows the take's whole history: a review of that
    // take naming no shot stales the shot's read too.
    const reject = { kind: "production-take-review", productionId: PRODUCTION, takeId: neighbours, review: { decision: "reject", shotId: "sh_13", citation } };
    await refused(reject, shot("sh_12"), wanted("sh_13"));
    const stale = await w.prepare(reject, [await shot("sh_13")]);
    await rejectTake(w.store, production(), { takeId: neighbours, by: "author", citation: { sheet: "maren-kest", field: "Light" } });
    assert.equal((await decide(w.lifecycle, w.log, stale)).status, "stale");
    assert.equal((await decide(w.lifecycle, w.log, await w.prepare(reject, [await shot("sh_13")]))).status, "completed");

    // A still's acceptance files that shot's own frame and nothing else.
    const frame = { kind: "production-take-review", productionId: PRODUCTION, takeId: still, review: { decision: "accept", shotId: "sh_12" } };
    assert.equal((await decide(w.lifecycle, w.log, await w.prepare(frame, [await shot("sh_12")]))).status, "completed");
    assert.ok(production().selections["sh_12"]!.startFrameArtifactId, "the still is the shot's frame");

    // Accepting a clip seeds the scene's next shot and clears what continued the take it replaces.
    const clipAccept = { kind: "production-take-review", productionId: PRODUCTION, takeId: rejected, review: { decision: "accept", shotId: "sh_12" } };
    await refused(clipAccept, shot("sh_12"), wanted());
    assert.equal((await decide(w.lifecycle, w.log, await w.prepare(clipAccept, [await scene("sc_04")]))).status, "completed");
    assert.equal(production().selections["sh_12"]!.acceptedTakeId, rejected);
    assert.equal(production().selections["sh_13"]?.startFrameTakeId, rejected, "the scene's next shot is seeded");

    // A review for a shot the take was not made for reads a take outside that shot's share.
    const elsewhere = { kind: "production-take-review", productionId: PRODUCTION, takeId: neighbours, review: { decision: "reject", shotId: "sh_12", citation } };
    await refused(elsewhere, scene("sc_04"), /A production-take-review action requires a complete current takes read\./);
    assert.equal(w.intents(elsewhere, [await w.takes()]).length, 1);
  });

  // Scenes drafted before shot ids were minted production-wide can share one, and with it that
  // shot's takes and choice: such a shot is held by no one scene, so only its own read will do.
  it("keeps a shot two scenes share off any one scene's read", async () => {
    const w = await film();
    const bundle = w.store.getBundle(), production = bundle.productions.find(candidate => candidate.meta.id === PRODUCTION)!;
    const twin = production.scenes.find(candidate => candidate.id === "sc_06")!;
    if (isGraphScene(twin)) throw new Error("the fixture's scenes keep their shots in order");
    twin.shots = [...twin.shots, structuredClone(orderedShots(production.scenes.find(candidate => candidate.id === "sc_04")!)[0]!)];
    const chosen = production.selections["sh_12"]!.acceptedTakeId!;
    const [scene, shot, whole] = [await w.takes({ sceneId: "sc_04" }), await w.takes({ shotId: "sh_12" }), await w.takes()];
    const trim = { kind: "production-take-trim", productionId: PRODUCTION, shotId: "sh_12", takeId: chosen, trimInSec: 0.5 };
    assert.throws(() => w.intents(trim, [scene]), new RegExp(`list_takes for ${PRODUCTION} with shotId sh_12, or for the whole production`));
    assert.equal(w.intents(trim, [shot]).length, 1);
    const accept = { kind: "production-take-review", productionId: PRODUCTION, takeId: "tk_01J8C0000000000000000000C3", review: { decision: "accept", shotId: "sh_12" } };
    assert.throws(() => w.intents(accept, [scene]), /A production-take-review action requires a complete current takes read\./);
    assert.equal(w.intents(accept, [whole]).length, 1);
  });

  it("goes stale when its own scene's takes change, never when another scene's do, and still takes the production's read", async () => {
    const w = await film();
    const own = async () => w.takes({ sceneId: "sc_04" });
    const first = await w.prepare(clip("sh_12"), [w.scene(), await own()]);
    await recordUploadedShotFrameTake(w.store, PRODUCTION, "sh_20", "elsewhere.png", png);
    assert.equal((await decide(w.lifecycle, w.log, first)).status, "queued", "another scene's take leaves the card current");

    const second = await w.prepare(clip("sh_12"), [w.scene(), await own()]);
    await recordUploadedShotFrameTake(w.store, PRODUCTION, "sh_13", "neighbour.png", png);
    assert.equal((await decide(w.lifecycle, w.log, second)).status, "stale", "a take landing in its scene refuses it");

    // One shot's read is fenced on that shot: its neighbour's new take leaves it current, its own does not.
    const third = await w.prepare(clip("sh_12"), [w.scene(), await w.takes({ shotId: "sh_12" })]);
    await recordUploadedShotFrameTake(w.store, PRODUCTION, "sh_13", "neighbour-again.png", png);
    assert.equal((await decide(w.lifecycle, w.log, third)).status, "queued");
    const fourth = await w.prepare(clip("sh_12"), [w.scene(), await w.takes({ shotId: "sh_12" })]);
    await recordUploadedShotFrameTake(w.store, PRODUCTION, "sh_12", "own.png", png);
    assert.equal((await decide(w.lifecycle, w.log, fourth)).status, "stale");

    const whole = await w.prepare(clip("sh_12"), [w.scene(), await w.takes()]);
    assert.equal(whole.baseObservations.find(observation => observation.requirement === "takes")?.target, PRODUCTION);
    assert.equal((await decide(w.lifecycle, w.log, whole)).status, "queued", "the production's read is still accepted");
    assert.equal(w.queued(), 3);
  });

  // A scene's share is the takes of the shots it holds, so a card before it that deletes a shot
  // changes the read the card after it cited. That card is checked against the scene the deletion leaves.
  it("checks a card waiting on a scene card against the takes of the scene that card leaves", async () => {
    const w = await film();
    const own = await w.takes({ sceneId: "sc_04" }), receipts = [w.scene(), own];
    const before = own.observedRevisionOrDigest;
    const one = turn(w.conversationId, w.entryContext, { receipts, actions: [
      ModelWorldChatActionSchema.parse({ kind: "production-scene-command", productionId: PRODUCTION, sceneId: "sc_04", ref: "drop",
        command: { kind: "delete-shot", shotId: "sh_13" }, checkReceiptIds: [receipts[0]!.id] }),
      ModelWorldChatActionSchema.parse({ ...clip("sh_12"), after: ["drop"], checkReceiptIds: receipts.map(receipt => receipt.id) }),
    ] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one, w.actionDeps);
    await appendTurn(w.log, one, prepared); await bindAll(w.lifecycle, prepared);
    const cards = (await loaded(w.log)).actions;
    assert.equal((await decide(w.lifecycle, w.log, cards[0]!)).status, "completed");
    assert.notEqual((await w.takes({ sceneId: "sc_04" })).observedRevisionOrDigest, before, "shot 13's take has left the scene's read");
    assert.equal((await decide(w.lifecycle, w.log, cards[1]!)).status, "queued");
    assert.equal(w.queued(), 1);
  });

  // The guide and the check are two lists; a kind told to read one scene's takes must be one that accepts it.
  it("accepts the scene's read for every action the guide names it for", async () => {
    const w = await film();
    const examples = WORLD_CHAT_SHAPE_EXAMPLES.worldActions as Record<string, Record<string, unknown>>;
    const kinds = ACTION_GUIDE_ENTRIES.map(entry => entry.kind).filter(kind => /list_takes with this action's sceneId/.test(describeAction(kind)?.readInstructions ?? ""));
    assert.deepEqual([...kinds].sort(), ["production-frame-run-start", "production-scene-dispatch", "production-shot-frame-clear",
      "production-take-file", "production-take-generation", "production-take-import"]);
    for (const kind of kinds) {
      const example = examples[kind]!;
      const read = await w.takes({ sceneId: example["sceneId"] });
      assert.equal(w.intents(example, [currentReceipt(w.store, "scenes", `${PRODUCTION}:${String(example["sceneId"])}`), read]).length, 1, `${kind} takes its scene's read`);
    }
  });
});

/**
 * A turn of accept cards (issue 3417, SPEC-041 R-131). Arke read Midnight Kitchen's takes once, to
 * the end, and put up an accept card for each board's pass; the first accept changed the scene's
 * choices that every other card's read covered, and sixteen of seventeen read "Needs a fresh
 * review". Chained with after, each card is checked against the takes the cards before it leave.
 */
describe("a turn of accept cards chained in order (issue 3417)", () => {
  const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
  const citation = { sheet: "maren-kest", field: "Look" };
  const png = encodePng(solidImage(2, 2, [40, 60, 90, 255]));

  async function boards(deps: WorldChatActionAdapterDeps = {}) {
    const w = await setup(context, deps);
    const leases = new QueryLeaseRegistry(() => w.store.worldId);
    const lease = leases.mint({ worldId: w.store.worldId, conversationId: w.conversationId, runId: newId("run"), allowedAttachmentIds: [] });
    const retrieval = new WorldChatRetrieval({ leases, getBundle: () => w.store.getBundle(), getIndex: () => null,
      attachments: new WorldChatAttachmentStore(w.store.dir), findAttachment: async () => null });
    /** A takes read as Arke took it, brief and to its last page: its final receipt. */
    const read = async (scope: Record<string, unknown>) => {
      const args = { productionId: PRODUCTION, detail: "brief", ...scope };
      let outcome = await retrieval.call(lease.token, "list_takes", args);
      while (outcome.receipt.nextCursor) outcome = await retrieval.call(lease.token, "list_takes", { ...args, cursor: outcome.receipt.nextCursor });
      return outcome.receipt;
    };
    let landed = 0;
    /** A board's pass and a segment per shot, as a generation card's board lands them. */
    const board = async (shots: readonly string[]): Promise<Take[]> => {
      const landing = `productions/${PRODUCTION}/incoming/board-${++landed}`;
      await mkdir(join(w.store.dir, landing), { recursive: true });
      await writeFile(join(w.store.dir, landing, "output-1.mp4"), Buffer.from("fake-mp4-bytes-fake-mp4-bytes"));
      return recordTakesFromJob(w.store, {
        id: newId("jb"), idempotencyKey: ulid(), worldId: w.store.worldId, productionId: PRODUCTION,
        target: { kind: "scene-pass", id: "sc_04", coversShots: [...shots] }, capability: "video", provider: "fal", model: "seedance-2.0",
        params: { prompt: "the board prompt", provenance: { canonRevision: 42, sheets: {} },
          shotPlan: shots.map((shotId, index) => ({ shotId, number: Number(shotId.slice(3)), startSec: index * 6, endSec: index * 6 + 6 })) },
        estimatedMicroUsd: 400000, status: "succeeded", providerJobId: `fal_board_${landed}`, attempt: 1, landing: { dir: landing },
        landedFiles: [`${landing}/output-1.mp4`], error: null, createdAt: AT, updatedAt: AT,
      }, null);
    };
    const production = () => w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
    /** One turn of cards, bound as a thread binds them, in the turn's order. */
    const put = async (actions: Record<string, unknown>[], receipts: WorldChatCheckReceipt[]) => {
      const one = turn(w.conversationId, context, { receipts, actions: actions.map((action) => ModelWorldChatActionSchema.parse(action)) });
      const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
      await appendTurn(w.log, one, prepared);
      await bindAll(w.lifecycle, prepared);
      const cards = (await loaded(w.log)).actions;
      return prepared.map(({ intent }) => cards.find((card) => card.actionId === intent.actionId)!);
    };
    const approve = async (card: ConversationActionCard) => (await decide(w.lifecycle, w.log, card)).status;
    /** A card refused as stale for what it read of the takes, not for anything else about it. */
    const refusedStale = async (card: ConversationActionCard, why: string) => {
      const decided = await decide(w.lifecycle, w.log, card);
      assert.equal(decided.status, "stale", why);
      assert.equal(decided.detail, "The takes changed after this action was prepared.", why);
    };
    return { ...w, read, board, production, put, approve, refusedStale };
  }

  /** Accept a board's pass from its first shot, as Arke does, citing the reads given. */
  const accept = (pass: Take, reads: readonly WorldChatCheckReceipt[], sequence: { ref?: string; after?: string[] } = {}) => ({
    kind: "production-take-review", productionId: PRODUCTION, takeId: pass.id, review: { decision: "accept", shotId: pass.coversShots[0] },
    checkReceiptIds: reads.map((receipt) => receipt.id), ...sequence,
  });

  it("applies a scene's board accepts in turn, each against the takes the boards before it leave", async () => {
    const w = await boards();
    const [first, ...firstSegments] = await w.board(["sh_12", "sh_13"]);
    const [second, ...secondSegments] = await w.board(["sh_14", "sh_15"]);
    // A remake of the second board, chained after it as Arke chained B17.2 after B17.
    const [remake, ...remakeSegments] = await w.board(["sh_14", "sh_15"]);
    const scene = await w.read({ sceneId: "sc_04" });
    const cards = await w.put([accept(first!, [scene], { ref: "b1" }), accept(second!, [scene], { ref: "b2", after: ["b1"] }),
      accept(remake!, [scene], { ref: "b2-remake", after: ["b2"] })], [scene]);
    assert.deepEqual(cards.map((card) => card.status), ["pending", "pending", "pending"]);
    assert.equal(cards[0]!.baseObservations.find((observation) => observation.requirement === "takes")?.target, `${PRODUCTION}:sc_04`,
      "the first card stands on the read itself");
    assert.equal(cards[1]!.baseObservations.find((observation) => observation.requirement === "takes")?.target, `${PRODUCTION}:sc_04::chained`);
    // The remake shows the choice it will replace: the segment the board before it selects.
    assert.equal(cards[2]!.shown.body.family === "take-review" ? cards[2]!.shown.body.currentSelection : undefined, secondSegments[0]!.id);

    for (const card of cards) assert.equal(await w.approve(card), "completed", card.shown.title);
    const after = w.production();
    assert.deepEqual(["sh_12", "sh_13", "sh_14", "sh_15"].map((shotId) => after.selections[shotId]?.acceptedTakeId),
      [...firstSegments, ...remakeSegments].map((segment) => segment.id));
    // The first board seeded the second's first shot, and the accepts after it kept the seed.
    assert.equal(after.selections["sh_14"]?.startFrameTakeId, first!.id);
    assert.deepEqual(after.reviews.slice(-9).map((review) => review.takeId),
      [first, ...firstSegments, second, ...secondSegments, remake, ...remakeSegments].map((take) => take!.id), "each card's decisions, in turn");
  });

  // R-131 is unchanged for a card that does not wait: the read it cites is the read it is held to.
  it("still stales the card after the first when the turn's accepts are not chained", async () => {
    const w = await boards();
    const [first] = await w.board(["sh_12", "sh_13"]);
    const [second] = await w.board(["sh_14", "sh_15"]);
    const scene = await w.read({ sceneId: "sc_04" });
    const cards = await w.put([accept(first!, [scene]), accept(second!, [scene])], [scene]);
    assert.equal(await w.approve(cards[0]!), "completed");
    await w.refusedStale(cards[1]!, "the first accept changed the read it cites");
    assert.equal(w.production().selections["sh_14"]?.acceptedTakeId ?? null, null);
  });

  // A board's accept seeds the next board's first shot: that is the change it states, and the next
  // card waits for it. Any other change to that shot, here the person clearing the seed, is not.
  it("stales a chained card whose own shot changed outside the chain, even the shot the board before it seeded", async () => {
    const w = await boards();
    const [first] = await w.board(["sh_12", "sh_13"]);
    const [second] = await w.board(["sh_14", "sh_15"]);
    const scene = await w.read({ sceneId: "sc_04" });
    const cards = await w.put([accept(first!, [scene], { ref: "b1" }), accept(second!, [scene], { ref: "b2", after: ["b1"] })], [scene]);
    assert.equal(await w.approve(cards[0]!), "completed");
    assert.equal(w.production().selections["sh_14"]?.startFrameTakeId, first!.id, "the first board seeded the second's first shot");
    assert.deepEqual(await clearShotFrame(w.store, PRODUCTION, "sh_14"), { ok: true, cleared: true });
    await w.refusedStale(cards[1]!, "its first shot's seed was cleared by hand");
    assert.equal(w.production().selections["sh_14"]?.acceptedTakeId ?? null, null, "nothing of the second board was accepted");
  });

  it("stales a chained card when a take lands in its scene, or a review outside the chain, after the cards before it", async () => {
    const w = await boards();
    const [first] = await w.board(["sh_12", "sh_13"]);
    const [second, ...secondSegments] = await w.board(["sh_14", "sh_15"]);
    const scene = await w.read({ sceneId: "sc_04" });
    const landing = await w.put([accept(first!, [scene], { ref: "b1" }), accept(second!, [scene], { ref: "b2", after: ["b1"] })], [scene]);
    assert.equal(await w.approve(landing[0]!), "completed");
    await recordUploadedShotFrameTake(w.store, PRODUCTION, "sh_15", "own.png", png);
    await w.refusedStale(landing[1]!, "a take landing on its shot");

    const [redo] = await w.board(["sh_12", "sh_13"]);
    const fresh = await w.read({ sceneId: "sc_04" });
    const reviewed = await w.put([accept(redo!, [fresh], { ref: "b1" }), accept(second!, [fresh], { ref: "b2", after: ["b1"] })], [fresh]);
    assert.equal(await w.approve(reviewed[0]!), "completed");
    await rejectTake(w.store, w.production(), { takeId: secondSegments[1]!.id, shotId: "sh_15", by: "author", citation });
    await w.refusedStale(reviewed[1]!, "a rejection by hand of its own segment");
  });

  it("applies a chained card whose read the card before it left untouched", async () => {
    const w = await boards();
    const [first, ...segments] = await w.board(["sh_12", "sh_13"]);
    const elsewhere = await recordUploadedShotFrameTake(w.store, PRODUCTION, "sh_20", "elsewhere.png", png);
    const [scene, shot] = [await w.read({ sceneId: "sc_04" }), await w.read({ shotId: "sh_20" })];
    const cards = await w.put([
      { kind: "production-take-review", productionId: PRODUCTION, takeId: elsewhere.id, ref: "other",
        review: { decision: "reject", shotId: "sh_20", citation }, checkReceiptIds: [shot.id] },
      accept(first!, [scene], { ref: "b1", after: ["other"] }),
    ], [scene, shot]);
    assert.equal(cards[1]!.baseObservations.find((observation) => observation.requirement === "takes")?.target, `${PRODUCTION}:sc_04::chained`,
      "checked as the card before it leaves the scene's takes, which is as it found them");
    assert.equal(await w.approve(cards[0]!), "completed");
    assert.equal(await w.approve(cards[1]!), "completed");
    assert.deepEqual(["sh_12", "sh_13"].map((shotId) => w.production().selections[shotId]?.acceptedTakeId), segments.map((segment) => segment.id));
  });

  // Two cards it waits on that do not wait on each other may be approved either way round.
  it("applies a card waiting on two others whichever of them is approved first", async () => {
    const w = await boards();
    const [first, ...segments] = await w.board(["sh_12", "sh_13"]);
    const [scene, light, lamps] = [await w.read({ sceneId: "sc_04" }), await w.read({ shotId: "sh_12" }), await w.read({ shotId: "sh_13" })];
    const reject = (takeId: string, shotId: string, ref: string, read: WorldChatCheckReceipt) => ({ kind: "production-take-review",
      productionId: PRODUCTION, takeId, ref, review: { decision: "reject", shotId, citation }, checkReceiptIds: [read.id] });
    const cards = await w.put([reject("tk_01J8C0000000000000000000C3", "sh_12", "light", light), reject("tk_01J8D0000000000000000000D4", "sh_13", "lamps", lamps),
      accept(first!, [scene], { ref: "b1", after: ["light", "lamps"] })], [scene, light, lamps]);
    assert.equal(await w.approve(cards[1]!), "completed");
    assert.equal(await w.approve(cards[0]!), "completed");
    assert.equal(await w.approve(cards[2]!), "completed");
    assert.deepEqual(["sh_12", "sh_13"].map((shotId) => w.production().selections[shotId]?.acceptedTakeId), segments.map((segment) => segment.id));
  });

  // A card before it may review the same take, and the history the card showed gains that review
  // when it lands (Codex on PR 3435). Only the reviews of the cards it waits on may be added.
  it("applies two chained reviews of one take, and still stales the second on a review of it by hand", async () => {
    const w = await boards();
    const [first] = await w.board(["sh_12", "sh_13"]);
    const [second] = await w.board(["sh_14", "sh_15"]);
    const scene = await w.read({ sceneId: "sc_04" });
    const reject = (pass: Take, shotId: string, field: string, sequence: { ref: string; after?: string[] }) => ({ kind: "production-take-review",
      productionId: PRODUCTION, takeId: pass.id, review: { decision: "reject", shotId, citation: { sheet: "maren-kest", field } },
      checkReceiptIds: [scene.id], ...sequence });
    const cards = await w.put([reject(first!, "sh_12", "Look", { ref: "r12" }), reject(first!, "sh_13", "Light", { ref: "r13", after: ["r12"] }),
      reject(second!, "sh_14", "Look", { ref: "r14", after: ["r13"] }), reject(second!, "sh_15", "Light", { ref: "r15", after: ["r14"] })], [scene]);
    assert.equal(await w.approve(cards[0]!), "completed");
    assert.equal(await w.approve(cards[1]!), "completed", "the second review of the first board's pass");
    assert.deepEqual(w.production().reviews.slice(-2).map((review) => [review.takeId, review.shotId, review.citation?.field]),
      [[first!.id, "sh_12", "Look"], [first!.id, "sh_13", "Light"]]);
    assert.equal(await w.approve(cards[2]!), "completed");
    await rejectTake(w.store, w.production(), { takeId: second!.id, shotId: "sh_15", by: "author", citation });
    await w.refusedStale(cards[3]!, "a review of its take by hand, beside the chain's");
  });

  // A trim shows the take it trims as selected, which the accept it waits on is what selects.
  it("puts up a trim chained after the accept that selects its take", async () => {
    const w = await boards();
    const [first, ...segments] = await w.board(["sh_12", "sh_13"]);
    const scene = await w.read({ sceneId: "sc_04" });
    const cards = await w.put([accept(first!, [scene], { ref: "b1" }), { kind: "production-take-trim", productionId: PRODUCTION,
      shotId: "sh_13", takeId: segments[1]!.id, trimInSec: 0.5, after: ["b1"], checkReceiptIds: [scene.id] }], [scene]);
    assert.deepEqual(cards.map((card) => card.status), ["pending", "pending"]);
    assert.equal(await w.approve(cards[0]!), "completed");
    assert.equal(await w.approve(cards[1]!), "completed");
    assert.equal(w.production().selections["sh_13"]?.trimInSec, 0.5);
  });

  // A still's acceptance files a picture whose id is minted when it is approved: no dry run names
  // what it leaves, so a card after it that reads its shot goes stale when it lands, as it did before.
  it("stales a chained card after a still's acceptance on one of its shots", async () => {
    const w = await boards();
    const [second] = await w.board(["sh_14", "sh_15"]);
    const frame = await recordUploadedShotFrameTake(w.store, PRODUCTION, "sh_14", "drawn.png", png);
    const scene = await w.read({ sceneId: "sc_04" });
    const cards = await w.put([
      { kind: "production-take-review", productionId: PRODUCTION, takeId: frame.id, ref: "frame",
        review: { decision: "accept", shotId: "sh_14" }, checkReceiptIds: [scene.id] },
      accept(second!, [scene], { ref: "b2", after: ["frame"] }),
    ], [scene]);
    assert.equal(await w.approve(cards[0]!), "completed");
    assert.ok(w.production().selections["sh_14"]?.startFrameArtifactId, "the still is the shot's frame");
    await w.refusedStale(cards[1]!, "a picture no dry run could name");
  });

  // A board's accept that first cuts the board again where its picture cuts (issue 3410) mints
  // segments no dry run names: a card chained after it goes stale when it lands, as after a still's
  // acceptance, rather than applying to a choice the board no longer has.
  it("stales a chained card after a board accept that cuts the board again (issue 3410)", async () => {
    const w = await boards({ passCuts: async () => ({ durationSec: 12, cuts: [6.9] }) });
    const [first, ...segments] = await w.board(["sh_12", "sh_13"]);
    const [second] = await w.board(["sh_14", "sh_15"]);
    const scene = await w.read({ sceneId: "sc_04" });
    const cards = await w.put([accept(first!, [scene], { ref: "b1" }),
      { kind: "production-take-trim", productionId: PRODUCTION, shotId: "sh_13", takeId: segments[1]!.id, trimInSec: 0.5, after: ["b1"], checkReceiptIds: [scene.id] },
      accept(second!, [scene], { ref: "b2", after: ["b1"] })], [scene]);
    assert.deepEqual(cards.map((card) => card.status), ["pending", "pending", "pending"], "put up as the board's segments stand");
    assert.equal(await w.approve(cards[0]!), "completed");
    const chosen = w.production().selections["sh_13"]?.acceptedTakeId;
    assert.ok(chosen !== undefined && chosen !== null && chosen !== segments[1]!.id, "cut again at 6.9 s, and its new segment chosen");
    await w.refusedStale(cards[1]!, "a trim of the segment the projection chose, which the board no longer has chosen");
    await w.refusedStale(cards[2]!, "a board after it, whose read gained the new segments");
    assert.equal(w.production().selections["sh_13"]?.trimInSec, 0);
    assert.equal(w.production().selections["sh_14"]?.acceptedTakeId ?? null, null, "nothing of the second board was accepted");
  });
});

function quotedProduction(store: WorldStore, admitted: () => void) {
  return new GenerationQuotes(store, { compile: async action => {
    assert.equal(action.kind, "production-take-generation");
    if (action.kind !== "production-take-generation") throw new Error("Wrong action");
    return { inputs: [{ worldId: store.worldId, productionId: action.productionId,
      target: { kind: "shot", id: action.target.kind === "shot" ? action.target.shotId : action.target.memberShotIds[0] },
      capability: action.mode, provider: "fal", model: "test-model", estimatedMicroUsd: 40_000,
      params: { prompt: action.instruction ?? "Resolved production prompt" } }],
      body: { family: "generation", medium: action.mode, purpose: "Production take", prompt: action.instruction ?? "Resolved production prompt",
        references: [], provider: "fal", model: "test-model", quantity: 1, output: "Unselected candidate", cost: "Pending quote" } };
  } }, { enqueue: async () => { admitted(); }, jobs: () => [] });
}

async function setup(
  entryContext: WorldChatContext = { kind: "world" },
  actionDeps: WorldChatActionAdapterDeps | ((store: WorldStore) => WorldChatActionAdapterDeps) = {},
  /** Files put in the world's folder before the store first scans it, so they are the world as found. */
  beforeOpen?: (dir: string) => Promise<void>,
  /** The store's, the adapters' and the lifecycle's clock, for a test that lets time pass. */
  clock: () => string = NOW,
  extensions?: import("../../src/extensions/registry.js").ExtensionRegistry,
) {
  const dir = await makeTempWorld();
  await beforeOpen?.(dir);
  const store = await WorldStore.open(dir, { clock });
  closeOnCleanup(() => store.close());
  const gate = new ProposalManager(store, extensions);
  const conversationId = newId("cv") as ConversationId;
  const log = new WorldChatStore(conversationDir(dir, conversationId));
  await log.create(conversationId, AT);
  await log.append({ type: "conversation.created", title: "Actions", entryContext }, { at: AT });
  const resolvedDeps = typeof actionDeps === "function" ? actionDeps(store) : actionDeps;
  const adapters = worldChatActionAdapters(store, gate, clock, resolvedDeps);
  const lifecycle = new ConversationActionLifecycle({
    worldPath: dir,
    worldId: store.worldId,
    adapters,
    now: clock,
  });
  return { store, gate, conversationId, log, lifecycle, adapters, entryContext, actionDeps: resolvedDeps };
}

async function loaded(log: WorldChatStore) {
  const meta = (await log.readMeta())!;
  return foldConversation(meta.id, meta.createdAt, (await log.read()).events).view;
}

async function appendTurn(
  log: WorldChatStore,
  turn: WorldChatActionTurn,
  prepared: ReturnType<typeof prepareWorldChatActions>,
  runId?: WorldChatCheckReceipt["runId"],
): Promise<void> {
  await log.append(
    {
      type: "turn.completed",
      message: {
        id: newId("msg") as MessageId,
        turnId: turn.turnId,
        role: "studio",
        text: "I prepared that for review.",
        attachmentIds: [],
        createdAt: AT,
      },
      run: {
        id: runId ?? newId("run"),
        turnId: turn.turnId,
        basedOnConversationSeq: 1,
        status: "completed",
        adapter: "test",
        harnessCleanup: "not-required",
        contextDigest: `sha256:${"a".repeat(64)}`,
        startedAt: AT,
        endedAt: AT,
      },
      receipts: [...(turn.receipts ?? [])],
      candidates: [...turn.candidates],
      groups: [...turn.groups],
      tombstones: [],
      actionPrepareIntents: prepared.map((action) => action.intent),
    },
    { at: AT },
  );
}

async function bindAll(
  lifecycle: ConversationActionLifecycle,
  prepared: ReturnType<typeof prepareWorldChatActions>,
): Promise<void> {
  for (const action of prepared) await lifecycle.bindIntent(action.intent, action.payload);
}

async function decide(
  lifecycle: ConversationActionLifecycle,
  log: WorldChatStore,
  action: ConversationActionCard,
  decision: "approve" | "deny" = "approve",
) {
  return lifecycle.decide({
    kind: "conversation-action-decide",
    worldId: action.worldId,
    conversationId: action.conversationId,
    actionId: action.actionId,
    expectedConversationSeq: (await loaded(log)).seq,
    expectedStatus: "pending",
    decision,
    requestId: ulid(),
  });
}

function turn(
  conversationId: ConversationId,
  entryContext: WorldChatContext,
  over: Partial<WorldChatActionTurn> = {},
): WorldChatActionTurn {
  return {
    conversationId,
    turnId: newId("turn"),
    entryContext,
    existingCandidates: [],
    existingGroups: [],
    candidates: [],
    groups: [],
    bibleEdits: [],
    bibleBaseVersion: 1,
    sceneEdits: [],
    sceneBaseVersion: null,
    editorRequests: [],
    actions: [],
    at: AT,
    ...over,
  };
}

function currentReceipt(
  store: WorldStore,
  requirement: ArkeReadRequirement,
  target?: string,
  exportRecords: readonly ArkeExportReadRecord[] = [],
): WorldChatCheckReceipt {
  const bundle = store.getBundle();
  const fence = requirement === "bible" ? bibleFence(bundle) : requirement === "generation-routes" ? productionReadFence([]) : requirement === "bench" ? productionReadFence(benchReadRows(store.dir, target)) : requirement === "founding-build" ? buildItemsFence([]) : requirement === "world-metadata"
    ? worldMetadataFence(bundle)
    : requirement === "canon"
      ? canonFence(bundle)
      : requirement === "sheets"
        ? sheetsFence(bundle)
        : requirement === "art-direction"
          ? artDirectionFence(bundle)
          : requirement === "references"
            ? referencesFence(bundle, target?.startsWith("prop:") ? target.slice(5) : undefined)
            : requirement === "artifacts"
              ? artifactsFence(bundle, target?.startsWith("artifact:") ? target.slice(9) : undefined)
              : requirement === "voices"
                ? voicesFence(bundle)
              : requirement === "takes"
                ? takesFence(bundle.productions.find((candidate) => candidate.meta.id === target))
                : requirement === "series"
                  ? seriesFence(bundle)
                  : requirement === "story"
                    ? storyFence(bundle.productions.find((candidate) => candidate.meta.id === target))
                    : requirement === "seasons"
                      ? seasonFence(bundle.productions.find((candidate) => candidate.meta.id === target))
                      : requirement === "episodes"
                        ? episodesFence(bundle.productions.find((candidate) => candidate.meta.id === target))
                        : requirement === "chapters"
                          ? chaptersFence(bundle.productions.find((candidate) => candidate.meta.id === target))
                          : requirement === "scenes"
                            ? (() => {
                                const [productionId, sceneId, suffix] = (target ?? "").split(":");
                                const production = bundle.productions.find((candidate) => candidate.meta.id === productionId);
                                return sceneId
                                  ? suffix === "script"
                                    ? sceneScriptFence(production, sceneId)
                                    : sceneFence(production, sceneId)
                                  : scenesFence(production);
                              })()
                            : requirement === "timeline"
                              ? timelineFence(
                                  bundle.productions.find((candidate) => candidate.meta.id === target),
                                  bundle.artifacts,
                                )
                              : requirement === "routing"
                                ? routingFence(bundle.productions.find((candidate) => candidate.meta.id === target))
                                : requirement === "exports"
                                  ? exportsFence(exportRecords, store.worldId, target === store.worldId ? undefined : target)
                                  : requirement === "jobs"
                                    ? jobsFence([], store.worldId, target && target !== store.worldId ? target : undefined)
                : target && target !== store.worldId
                  ? productionMetadataFence(bundle, target)
                  : productionsFence(bundle);
  const targetId = target ?? (requirement === "bible" ? "bible" : requirement === "art-direction" ? "art-direction" : store.worldId);
  return {
    id: newId("check"),
    runId: newId("run"),
    tool: "target-read",
    status: "complete",
    consulted: [],
    target: { requirement, id: targetId },
    observedRevisionOrDigest: fence,
    complete: true,
    nextCursor: null,
    at: AT,
  };
}

function candidate(
  conversationId: ConversationId,
  title: string,
  over: Partial<WorldChangeCandidate> = {},
): WorldChangeCandidate {
  return {
    id: newId("cand") as CandidateId,
    conversationId,
    revision: 1,
    status: "live",
    settledness: "settled",
    classification: "canon.create",
    subject: { kind: "new", label: title },
    title,
    rationale: "The author settled it.",
    sourceMessageIds: [],
    evidence: [
      {
        kind: "message",
        messageId: newId("msg") as MessageId,
        quote: "make it so",
        start: 0,
        end: 10,
        purpose: "intent",
      },
    ],
    checks: {
      state: "complete",
      basedOnCanonRevision: 42,
      required: ["canon-search"],
      completed: ["canon-search"],
      consulted: [],
      likelyDuplicates: [],
      possibleAmendments: [],
      contradictionCandidates: [],
      explanation: "No overlap was found.",
    },
    createdAt: AT,
    updatedAt: AT,
    draft: { type: "lore", title, statement: `${title} is true.`, links: [] },
    ...over,
  } as WorldChangeCandidate;
}

describe("World Chat authority adapters", () => {
  for (const authoring of ["candidate", "typed"] as const) it(`reads retained ${authoring} sheet creation cards prose first without changing their approval envelope (#2047)`, async () => {
    const w = await setup();
    const points = ["Review harbour", "Review quay"].map(name => candidate(w.conversationId, name, {
      classification: "sheet.create",
      draft: { type: "location", name, role: "Harbour watch", region: "Slackwater", canonRules: [], links: [],
        sections: [{ heading: "Look", body: "Stone steps.\n\nA sheltered doorway." }, { heading: "Sound", body: "A quiet bell." }, { heading: "Customs", body: "Share the warning." }] },
    }));
    const receipts = [currentReceipt(w.store, "sheets"), currentReceipt(w.store, "canon")];
    const one = turn(w.conversationId, w.entryContext, authoring === "candidate" ? { candidates: points } : {
      receipts, actions: points.map(point => {
        if (point.classification !== "sheet.create") throw new Error("Expected sheet candidate");
        return ModelWorldChatActionSchema.parse({ kind: "sheet", checkReceiptIds: receipts.map(read => read.id),
          change: { operation: "create", sheetType: "location", name: point.draft.name, region: point.draft.region,
            canonRules: [], links: [], sections: point.draft.sections } });
      }),
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    await appendTurn(w.log, one, prepared);
    await bindAll(w.lifecycle, prepared);
    const journal = await w.log.read();
    const cards = (await loaded(w.log)).actions;
    assert.equal((await readWorldMeta(w.store.dir)).schemaVersion, 99);
    await assert.rejects(readWorldMeta(w.store.dir, { supports: 98 }), /newer|schema/i);
    const binding = journal.events.find(e => e.event.type === "action.prepared")!.event;
    if (binding.type !== "action.prepared") throw new Error("Expected binding");
    assert.equal(ConversationActionBindingSchema.safeParse({ ...binding.binding, sheetCreationProseFields: [10000] }).success, false);
    assert.equal(ConversationActionBindingSchema.safeParse({ ...binding.binding, sheetCreationProseFields: [11, 11] }).success, false);
    assert.equal(cards.length, 2);
    for (const card of cards) {
      assert.equal(card.shown.body.family, "authored-diff");
      if (card.shown.body.family !== "authored-diff") throw new Error("Expected sheet review");
      assert.ok(card.sheetCreationProseFields);
      assert.deepEqual(card.sheetCreationProseFields.map(index => card.shown.body.family === "authored-diff" && card.shown.body.fields[index]!.label.split(": ").at(-1)), ["Look", "Sound", "Customs"]);
      assert.equal(card.shown.body.fields[card.sheetCreationProseFields[0]!]!.after, "Stone steps.\n\nA sheltered doorway.");
      assert.ok(card.shown.body.fields.some(field => field.label.endsWith(": Region") && field.after === "Slackwater"));
      const candidates = new Map(points.map(point => [point.id, point]));
      if (authoring === "candidate") assert.deepEqual(sheetCreationProseFields(card, candidates), card.sheetCreationProseFields, "old candidate cards recover the same reading order");
      const later = new Map(points.map(point => {
        if (point.classification !== "sheet.create") throw new Error("Expected sheet candidate");
        return [point.id, { ...point, revision: point.revision + 1, draft: { ...point.draft, sections: point.draft.sections.slice(0, 2) } }] as const;
      }));
      assert.equal(sheetCreationProseFields(card, later), undefined, "a later draft removing a section cannot hide frozen prose");
      assert.equal(sheetCreationProseFields(card, new Map()), undefined, "missing retained evidence stays expanded");
      const edited = structuredClone(card);
      if (edited.shown.body.family !== "authored-diff") throw new Error("Expected sheet review");
      edited.shown.body.fields[0]!.before = "Old value";
      assert.equal(sheetCreationProseFields(edited, candidates), undefined, "amendments are never folded");
      const ambiguous = structuredClone(card);
      if (ambiguous.shown.body.family !== "authored-diff") throw new Error("Expected sheet review");
      ambiguous.shown.body.fields.push(ambiguous.shown.body.fields[card.sheetCreationProseFields[0]!]!);
      assert.equal(sheetCreationProseFields(ambiguous, candidates), undefined, "an ambiguous frozen review stays expanded");
    }
    assert.deepEqual(await w.log.read(), journal, "projecting a legacy card does not rewrite the journal");
    let validationUpgrades = 0;
    const ensureSchema = w.store.ensureSchemaVersion.bind(w.store);
    w.store.ensureSchemaVersion = async (version, source) => {
      if (source === "sheet-creation-card-review") validationUpgrades++;
      await ensureSchema(version, source);
    };
    assert.equal((await decide(w.lifecycle, w.log, cards[0]!)).status, "completed");
    assert.equal(validationUpgrades, 0, "checking an existing card never requests a layout schema upgrade");
    assert.equal((await decide(w.lifecycle, w.log, cards[1]!, "deny")).status, "denied");
    const reopened = await loaded(new WorldChatStore(conversationDir(w.store.dir, w.conversationId)));
    assert.deepEqual(reopened.actions.map(card => card.status), ["completed", "denied"]);
    for (const [index, card] of reopened.actions.entries()) {
      assert.deepEqual(card.shown, cards[index]!.shown);
      assert.equal(card.previewDigest, cards[index]!.previewDigest);
      assert.deepEqual(card.sheetCreationProseFields, cards[index]!.sheetCreationProseFields);
    }
    assert.ok(w.store.getBundle().sheets.some(sheet => sheet.name === "Review harbour"));
    assert.ok(!w.store.getBundle().sheets.some(sheet => sheet.name === "Review quay"));
  });

  for (const decision of ["approve", "deny"] as const) it(`keeps one chapter decision surface through ${decision} and reopening (#2016)`, async () => {
    const w = await setup({ kind: "production", productionId: "the-ledger-of-nights" });
    const chapter = () => w.store.getBundle().productions.find(p => p.meta.id === "the-ledger-of-nights")!.chapters.find(c => c.id === "neap")!;
    const before = structuredClone(chapter());
    const proposalsBefore = w.store.getBundle().proposals.length;
    const receipts = [currentReceipt(w.store, "chapters", "the-ledger-of-nights"), currentReceipt(w.store, "story", "the-ledger-of-nights")];
    const one = turn(w.conversationId, w.entryContext, { receipts, actions: [{
      kind: "production-chapter", productionId: "the-ledger-of-nights", checkReceiptIds: receipts.map(r => r.id),
      change: { operation: "edit", chapterId: "neap", changes: { synopsis: "The ledger answers." } },
    }] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    await appendTurn(w.log, one, prepared); await bindAll(w.lifecycle, prepared);
    const pending = await loaded(w.log), card = pending.actions[0]!;
    assert.equal(w.store.getBundle().proposals.length, proposalsBefore + 1);
    assert.ok(card.availableDecisions.includes("approve"));
    const project = async (view = pending) => (await projectHumanDecisions(w.store, view, w.store.getBundle(), [])).cards.filter(c => c.body.control.kind === "proposal");
    assert.deepEqual(await project(), [], "the action owns the proposal decision");
    assert.deepEqual(await project({ ...pending, actions: [{ ...card, availableDecisions: ["deny"], blockedReason: "Wait for the preceding action." }] }), [],
      "a blocked action retains its own explanation and Deny without a second acceptance path");
    for (const status of ["approved", "awaiting-host", "queued", "running"] as const) {
      assert.deepEqual(await project({ ...pending, actions: [{ ...card, status, availableDecisions: [] }] }), []);
    }
    for (const status of ["completed", "failed", "cancelled", "denied", "stale", "superseded"] as const) {
      assert.equal((await project({ ...pending, actions: [{ ...card, status, availableDecisions: [] }] })).length, 1,
        `a retained proposal with a ${status} action stays recoverable`);
    }
    const independent = structuredClone(w.store.getBundle());
    independent.proposals[0]!.proposal.worldChatOrigins = [{ requestId: ulid(), conversationId: pending.id,
      candidateId: newId("cand"), candidateRevision: 1, targetPaths: [], fields: [] }];
    const independentCards = (await projectHumanDecisions(w.store, { ...pending, actions: [] }, independent, [])).cards;
    assert.equal(independentCards.filter(c => c.body.control.kind === "proposal").length, 1, "a conversation's independent proposal remains reachable");
    assert.deepEqual(await project(await loaded(new WorldChatStore(w.log.dir))), [], "journal reload keeps one review");
    assert.equal((await decide(w.lifecycle, w.log, card, decision)).status, decision === "approve" ? "completed" : "denied");
    assert.equal(w.store.getBundle().proposals.length, proposalsBefore);
    assert.deepEqual(await project(await loaded(w.log)), []);
    assert.equal(chapter().synopsis, decision === "approve" ? "The ledger answers." : before.synopsis);
    assert.equal(chapter().bodyHash, before.bodyHash);
    assert.equal(chapter().version, before.version + (decision === "approve" ? 1 : 0));
  });

  it("accepted chapter drafts promote outlines when the optional status is omitted", async () => {
    for (const status of [undefined, "outlined"] as const) {
      const w = await setup();
      const productionId = "the-ledger-of-nights";
      const chapter = () => w.store.getBundle().productions.find(p => p.meta.id === productionId)!.chapters.find(c => c.id === "her-own-hand")!;
      const proposal = await stageWorldChatProductionAuthoredAction(w.store, w.gate, { actionId: newId("act"), conversationId: w.conversationId }, {
        kind: "world-chat-production-chapter", worldId: w.store.worldId,
        action: { kind: "production-chapter", productionId, checkReceiptIds: [], change: {
          operation: "edit", chapterId: "her-own-hand", changes: { body: "The bell stopped.", ...(status === undefined ? {} : { status }) },
        } },
      });
      assert.equal(chapter().status, "outlined", "staging does not change the accepted chapter");
      assert.equal(chapter().words, 0);
      assert.equal((await w.gate.accept(proposal.id)).status, "accepted");
      assert.equal(chapter().status, status ?? "drafted");
      assert.equal(chapter().words, status === undefined ? 3 : 0, "an explicit outline status remains authoritative");
    }
  });

  it("reserves default episode order after accepted and pending creations", async () => {
    const w = await setup();
    const productionId = await createProduction(w.store, { title: "Ordered season", medium: "video", productionKind: "microdrama", seriesTitle: "Ordered series" });
    const first = await createEpisode(w.store, { productionId, title: "First" });
    assert.ok(first.episodeId);
    const proposals = [];
    for (const [title, order] of [["Second", 5], ["Third", undefined], ["Fourth", undefined]] as const) {
      proposals.push(await stageWorldChatProductionAuthoredAction(w.store, w.gate, {
        actionId: newId("act"), conversationId: w.conversationId,
      }, {
        kind: "world-chat-production-episode",
        worldId: w.store.worldId,
        action: { kind: "production-episode", productionId, change: { operation: "create", title, scenes: [], ...(order === undefined ? {} : { order }) }, checkReceiptIds: [] },
      }));
    }
    for (const proposal of proposals.reverse()) assert.equal((await w.gate.accept(proposal.id)).status, "accepted");
    const episodes = w.store.getBundle().productions.find((production) => production.meta.id === productionId)!.episodes;
    assert.deepEqual(episodes.map((episode) => episode.order).sort((a, b) => a - b), [1, 5, 6, 7]);
  });

  it("names a created episode after its title, and a second of the same title after that", async () => {
    // A mutation sample found the id untested: with the slug's fallback flipped, every created
    // episode's id stem became `episode`, and the season kept accepting them.
    const w = await setup();
    const productionId = await createProduction(w.store, { title: "Named season", medium: "video", productionKind: "microdrama", seriesTitle: "Named series" });
    const create = async (title: string) => {
      const proposal = await stageWorldChatProductionAuthoredAction(w.store, w.gate, { actionId: newId("act"), conversationId: w.conversationId }, {
        kind: "world-chat-production-episode",
        worldId: w.store.worldId,
        action: { kind: "production-episode", productionId, change: { operation: "create", title, scenes: [] }, checkReceiptIds: [] },
      });
      assert.equal((await w.gate.accept(proposal.id)).status, "accepted");
    };
    await create("The Missing Night");
    await create("The Missing Night");
    await create("   ");
    const production = w.store.getBundle().productions.find((entry) => entry.meta.id === productionId)!;
    assert.deepEqual(production.episodes.map((episode) => episode.id), ["ep_the-missing-night", "ep_the-missing-night-2", "ep_episode"], "the title, the title stepped, and the fallback for a title that slugs to nothing");
    assert.deepEqual(Object.values(production.episodeFiles).sort(), ["episode", "the-missing-night", "the-missing-night-2"], "and the file stems follow the ids");
  });

  it("requires a coordinator-issued complete timeline receipt when a live run prepares an editor request", async () => {
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const w = await setup(context);
    const timeline = await assembleStory(w.store, PRODUCTION);
    const clips = orderedTrackClips(timeline.tracks[0]!);
    const request = { summary: "Move the second shot earlier", commands: [{ kind: "move-adjacent" as const, clipId: clips[1]!.id, direction: "earlier" as const }] };
    const withoutRead = turn(w.conversationId, context, { editorRequests: [request], receipts: [] });
    assert.throws(
      () => prepareWorldChatActions(w.store, w.lifecycle, withoutRead),
      /complete current timeline read/,
    );

    const production = w.store.getBundle().productions.find((entry) => entry.meta.id === PRODUCTION)!;
    const receipt: WorldChatCheckReceipt = {
      id: newId("check"),
      runId: newId("run"),
      tool: "target-read",
      status: "complete",
      consulted: [],
      target: { requirement: "timeline", id: PRODUCTION },
      observedRevisionOrDigest: timelineFence(production, w.store.getBundle().artifacts),
      complete: true,
      nextCursor: null,
      at: AT,
    };
    // A repeat diagnostic has its own target. Even a complete page at the current film revision cannot sign an edit.
    const diagnostic = { ...receipt, target: { requirement: "timeline" as const, id: `${PRODUCTION}:cut-repeats:${timeline.revision}:0` } };
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, { ...withoutRead, receipts: [diagnostic] }), /complete current timeline read/);
    const [prepared] = prepareWorldChatActions(w.store, w.lifecycle, { ...withoutRead, receipts: [receipt] });
    assert.equal(prepared!.intent.baseObservations[0]!.receiptId, receipt.id);
  });

  it("requires the exact current Bible receipt for a whole-document replacement", async () => {
    const w = await setup();
    const liveTurn = turn(w.conversationId, w.entryContext, {
      bibleBaseVersion: w.store.getBundle().bible.version,
      bibleEdits: [{ op: "replace-document", text: "# Rewritten Bible" }],
      receipts: [],
    });
    assert.throws(
      () => prepareWorldChatActions(w.store, w.lifecycle, liveTurn),
      /complete current Bible read/,
    );

    const receipt: WorldChatCheckReceipt = {
      id: newId("check"),
      runId: newId("run"),
      tool: "target-read",
      status: "complete",
      consulted: [],
      target: { requirement: "bible", id: "bible" },
      observedRevisionOrDigest: `v${w.store.getBundle().bible.version}:sha256:${"0".repeat(64)}`,
      complete: true,
      nextCursor: null,
      at: AT,
    };
    assert.throws(
      () => prepareWorldChatActions(w.store, w.lifecycle, { ...liveTurn, receipts: [receipt] }),
      /complete current Bible read/,
    );

    receipt.observedRevisionOrDigest = bibleFence(w.store.getBundle());
    const [prepared] = prepareWorldChatActions(w.store, w.lifecycle, { ...liveTurn, receipts: [receipt] });
    assert.equal(prepared!.intent.baseObservations[0]!.receiptId, receipt.id);
  });

  it("recovers an existing proposal authority without staging a duplicate", async () => {
    const w = await setup();
    const point = candidate(w.conversationId, "The western bell rings under water");
    const oneTurn = turn(w.conversationId, w.entryContext, { candidates: [point] });
    const [prepared] = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    assert.ok(prepared);
    await appendTurn(w.log, oneTurn, [prepared]);

    const proposalAdapter = worldChatActionAdapters(w.store, w.gate, NOW)
      .find((adapter) => adapter.actionKind === "world-chat-proposal")!;
    const before = (await w.gate.listOpen()).length;
    const authority = await proposalAdapter.prepare!({ intent: prepared.intent, payload: prepared.payload });
    assert.equal((await w.gate.listOpen()).length, before + 1);
    await w.log.append(
      { type: "save.intent-recorded", requestId: prepared.intent.actionId, candidateIds: [point.id] },
      { at: AT },
    );
    assert.equal((await loaded(w.log)).deletionBlock, "wrap-up-in-flight");

    const result = await w.lifecycle.recoverConversation(w.conversationId);
    assert.equal(result.prepared, 1);
    assert.equal((await w.gate.listOpen()).length, before + 1);
    assert.equal((await loaded(w.log)).actions[0]!.authority.id, authority.authority.id);
    assert.notEqual((await loaded(w.log)).deletionBlock, "wrap-up-in-flight");
  });

  it("recovers an existing editor request without staging a duplicate", async () => {
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const w = await setup(context);
    const timeline = await assembleStory(w.store, PRODUCTION);
    const clips = orderedTrackClips(timeline.tracks[0]!);
    const oneTurn = turn(w.conversationId, context, {
      editorRequests: [{ summary: "Move the second shot earlier", commands: [{ kind: "move-adjacent", clipId: clips[1]!.id, direction: "earlier" }] }],
    });
    const [prepared] = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    assert.ok(prepared);
    await appendTurn(w.log, oneTurn, [prepared]);

    const editorAdapter = worldChatActionAdapters(w.store, w.gate, NOW)
      .find((adapter) => adapter.actionKind === "world-chat-editor-request")!;
    const authority = await editorAdapter.prepare!({ intent: prepared.intent, payload: prepared.payload });
    assert.equal(w.store.getBundle().productions.find((one) => one.meta.id === PRODUCTION)!.editorRequests.length, 1);

    const result = await w.lifecycle.recoverConversation(w.conversationId);
    assert.equal(result.prepared, 1);
    assert.equal(w.store.getBundle().productions.find((one) => one.meta.id === PRODUCTION)!.editorRequests.length, 1);
    assert.equal((await loaded(w.log)).actions[0]!.authority.id, authority.authority.id);
  });

  it("reconciles a proposal accepted before its card outcome was recorded", async () => {
    const w = await setup();
    const point = candidate(w.conversationId, "The western bell rings under water");
    const oneTurn = turn(w.conversationId, w.entryContext, { candidates: [point] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const action = (await loaded(w.log)).actions[0]!;
    const outcome = await acceptDecided(w.gate, action.authority.id);
    assert.ok(outcome.status === "accepted" || outcome.status === "no-op");

    const recovered = await w.lifecycle.recoverConversation(w.conversationId);
    assert.equal(recovered.reconciled, 1);
    assert.equal((await loaded(w.log)).actions[0]!.status, "completed");
    assert.equal((await loaded(w.log)).candidates.find((one) => one.id === point.id)!.status, "accepted");
  });

  it("sends a stale card's proposal back to the conversation instead of leaving it open (issue 3104)", async () => {
    // Two shots for one scene settled in two turns: two cards, both prepared against one version.
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const w = await setup(context);
    const scene = () => w.store.getBundle().productions.find((one) => one.meta.id === PRODUCTION)!.scenes[0]!;
    const before = orderedShots(scene()).length;
    const cards: ConversationActionCard[] = [];
    const points: WorldChangeCandidate[] = [];
    for (const title of ["Black water", "The hold"]) {
      const point = candidate(w.conversationId, title, {
        classification: "development.shot",
        target: { kind: "shot", productionId: PRODUCTION, sceneId: scene().id },
        draft: { title, description: `${title}, held.` },
      } as Partial<WorldChangeCandidate>);
      const oneTurn = turn(w.conversationId, context, { existingCandidates: points, candidates: [point] });
      const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
      await appendTurn(w.log, oneTurn, prepared);
      await bindAll(w.lifecycle, prepared);
      points.push(point);
      cards.push((await loaded(w.log)).actions.at(-1)!);
    }
    assert.equal(cards.length, 2);

    assert.equal((await decide(w.lifecycle, w.log, cards[0]!)).status, "completed");
    assert.equal((await decide(w.lifecycle, w.log, cards[1]!)).status, "stale");
    assert.equal(await w.gate.isStaged(cards[1]!.authority.id), false, "nothing is left open to accept over the newer scene");
    assert.equal((await w.gate.listOpen()).filter((one) => one.kind === "scene-edit").length, 0);
    const view = await loaded(w.log);
    assert.equal(view.candidates.find((one) => one.id === points[1]!.id)!.status, "live", "the point is back on the rail");
    assert.equal(view.candidates.find((one) => one.id === points[0]!.id)!.status, "accepted");
    assert.equal(orderedShots(scene()).length, before + 1, "and the scene holds only what was accepted");
  });

  it("never discards a draft revised while its stale card is being cleaned up (codex on PR 3124)", async () => {
    // The edit is queued at the gate ahead of the cleanup's discard. Read outside the gate, the
    // cleanup saw the card's revision, and the discard then deleted the edit that landed first.
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const w = await setup(context);
    const sceneId = w.store.getBundle().productions.find((one) => one.meta.id === PRODUCTION)!.scenes[0]!.id;
    const point = candidate(w.conversationId, "Black water", {
      classification: "development.shot",
      target: { kind: "shot", productionId: PRODUCTION, sceneId },
      draft: { title: "Black water", description: "Black water, held." },
    } as Partial<WorldChangeCandidate>);
    const oneTurn = turn(w.conversationId, context, { candidates: [point] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions[0]!;
    const proposal = await w.gate.readManifest(card.authority.id);
    const proposalAdapter = w.adapters.find((adapter) => adapter.actionKind === "world-chat-proposal")!;

    const edit = w.gate.mergeFormEdit({
      proposalId: proposal.id,
      requestId: "edit-while-stale",
      path: proposal.targets[0]!.path,
      expectedDraftRevision: card.authorityRevision,
      edit: (content) => ({ content: content.replace("Black water, held.", "Black water, held longer.") }),
    });
    const cleanup = proposalAdapter.settleStale!({ ...card, status: "stale" });
    assert.equal((await edit).status, "updated");
    await cleanup;

    assert.equal(await w.gate.isStaged(proposal.id), true, "the revised draft is still there to decide");
    assert.equal((await w.gate.readManifest(proposal.id)).draftRevision, card.authorityRevision + 1);
    assert.equal((await loaded(w.log)).candidates.find((one) => one.id === point.id)!.status, "proposed", "and its point was not sent back");

    await proposalAdapter.settleStale!({ ...card, status: "stale", authorityRevision: card.authorityRevision + 1 });
    assert.equal(await w.gate.isStaged(proposal.id), false, "the draft the card names is the one that goes");
    assert.equal((await loaded(w.log)).candidates.find((one) => one.id === point.id)!.status, "live");
  });

  it("binds an atomic candidate group to one existing ProposalManager authority", async () => {
    const w = await setup();
    const groupId = newId("grp");
    const first = candidate(w.conversationId, "The west bell rings under water", { groupId });
    const second = candidate(w.conversationId, "The east bell answers through stone", { groupId });
    const group: CandidateGroup = {
      id: groupId,
      conversationId: w.conversationId,
      revision: 1,
      status: "live",
      title: "The answering bells",
      rationale: "Neither rule stands without the other.",
      members: [first, second].map((one) => ({ candidateId: one.id, revision: one.revision })),
      atomic: true,
    };
    const oneTurn = turn(w.conversationId, w.entryContext, { candidates: [first, second], groups: [group] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);

    assert.equal(prepared.length, 1, "the group is one permission decision");
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);

    const action = (await loaded(w.log)).actions[0]!;
    const proposal = await w.gate.readManifest(action.authority.id);
    assert.equal(action.authority.kind, "proposal-manager");
    assert.equal(proposal.worldChatOrigins?.length, 2);
    assert.deepEqual(new Set(proposal.worldChatOrigins?.map((origin) => origin.candidateId)), new Set([first.id, second.id]));
    assert.equal(
      (await w.gate.listOpen()).filter((one) => one.id === proposal.id).length,
      1,
      "the card projects the proposal instead of copying it",
    );

    const result = await decide(w.lifecycle, w.log, action);
    assert.equal(result.status, "completed");
    const accepted = (await loaded(w.log)).candidates.filter((one) => [first.id, second.id].includes(one.id));
    assert.ok(accepted.every((one) => one.status === "accepted"));
  });

  it("settles the shots one turn makes for one scene as one card that adds them in order (issue 3087)", async () => {
    // As it happened: four tentative shots laid out in one turn, settled in the next in another
    // order. Four cards against scene version 1 made the last three stale once the first landed.
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const w = await setup(context);
    const scene = () => w.store.getBundle().productions.find((one) => one.meta.id === PRODUCTION)!.scenes[0]!;
    const before = orderedShots(scene()).map((shot) => shot.id);
    const titles = ["Black water", "Gold on gold", "The far bank", "The hold"];
    const tentative = titles.map((title) => candidate(w.conversationId, title, {
      classification: "development.shot",
      settledness: "tentative",
      target: { kind: "shot", productionId: PRODUCTION, sceneId: scene().id },
      draft: { title, description: `${title}, held.` },
    } as Partial<WorldChangeCandidate>));
    const laidOut = turn(w.conversationId, context, { candidates: tentative });
    assert.deepEqual(prepareWorldChatActions(w.store, w.lifecycle, laidOut), [], "tentative shots make no card");
    await appendTurn(w.log, laidOut, []);

    const settled = tentative.map((one) => ({ ...one, settledness: "settled" as const, revision: 2 }));
    const rule = candidate(w.conversationId, "The lagoon never reflects her");
    const settling = turn(w.conversationId, context, {
      existingCandidates: tentative,
      candidates: [settled[3]!, settled[1]!, rule, settled[0]!, settled[2]!],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, settling);
    const shotCards = prepared.flatMap((one) => one.payload.kind === "world-chat-proposal" && one.payload.members.length > 1 ? [one.payload] : []);
    assert.equal(prepared.length, 2, "one card for the scene's shots, one for the rule");
    assert.equal(shotCards.length, 1);
    assert.deepEqual(shotCards[0]!.members, settled.map((one) => ({ candidateId: one.id, revision: 2 })), "in the order they were laid out");
    await appendTurn(w.log, settling, prepared);
    await bindAll(w.lifecycle, prepared);

    const card = (await loaded(w.log)).actions.find((one) => one.targets.length === 4)!;
    assert.equal((await w.gate.readManifest(card.authority.id)).worldChatOrigins?.length, 4);
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    const shots = orderedShots(scene());
    assert.deepEqual(shots.slice(0, before.length).map((shot) => shot.id), before, "the scene keeps what it had");
    assert.deepEqual(shots.slice(before.length).map((shot) => shot.title), titles, "and gains every shot, in order");
    const points = (await loaded(w.log)).candidates.filter((one) => settled.some((shot) => shot.id === one.id));
    assert.ok(points.length === 4 && points.every((one) => one.status === "accepted"));
  });

  it("does not write a Bible edit until approval and refuses it after the base moves", async () => {
    const w = await setup();
    if (!(await readBible(w.store.dir)).present) {
      await applyTurnBibleEdits(w.store, [{ op: "set-section", heading: "Opening", text: "Seed." }], {
        source: "test",
        baseVersion: 1,
      });
    }
    const before = await readBible(w.store.dir);
    const oneTurn = turn(w.conversationId, w.entryContext, {
      bibleBaseVersion: before.version,
      bibleEdits: [{ op: "set-section", heading: "Opening", text: "Only approval writes this." }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);

    assert.deepEqual(await readBible(w.store.dir), before, "preparation wrote only the card authority");
    const action = (await loaded(w.log)).actions[0]!;
    assert.equal(action.shown.body.family, "authored-diff");
    if (action.shown.body.family === "authored-diff") {
      assert.equal(action.shown.body.fields[0]!.before, "Seed.");
      assert.equal(action.shown.body.fields[0]!.after, "Only approval writes this.");
    }
    await applyTurnBibleEdits(w.store, [{ op: "set-section", heading: "Concurrent", text: "Moved." }], {
      source: "test",
      baseVersion: before.version,
    });

    const result = await decide(w.lifecycle, w.log, action);
    assert.equal(result.reason, "stale");
    assert.equal((await loaded(w.log)).actions[0]!.status, "stale");
    assert.equal((await readBible(w.store.dir)).text.includes("Only approval writes this."), false);
    await assert.rejects(readFile(join(w.store.dir, ".history/bible/prepared", `${action.actionId}.json`)), { code: "ENOENT" });
  });

  it("writes a scene rename only after its card is approved", async () => {
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_02" };
    const w = await setup(context);
    const production = w.store.getBundle().productions.find((one) => one.meta.id === PRODUCTION)!;
    const scene = production.scenes.find((one) => one.id === context.sceneId)!;
    const oneTurn = turn(w.conversationId, context, {
      sceneBaseVersion: sceneVersionFor(w.store, context),
      sceneEdits: [{ kind: "rename", title: "A Carded Scene" }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);

    assert.equal(
      w.store.getBundle().productions.find((one) => one.meta.id === PRODUCTION)!.scenes.find((one) => one.id === context.sceneId)!.title,
      scene.title,
    );
    const result = await decide(w.lifecycle, w.log, (await loaded(w.log)).actions[0]!);
    assert.equal(result.status, "completed");
    assert.equal(
      w.store.getBundle().productions.find((one) => one.meta.id === PRODUCTION)!.scenes.find((one) => one.id === context.sceneId)!.title,
      "A Carded Scene",
    );
  });

  it("stages one editor authority after the turn and applies it only after approval", async () => {
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const w = await setup(context);
    const timeline = await assembleStory(w.store, PRODUCTION);
    const clips = orderedTrackClips(timeline.tracks[0]!);
    const oneTurn = turn(w.conversationId, context, {
      editorRequests: [{ summary: "Move the second shot earlier", commands: [{ kind: "move-adjacent", clipId: clips[1]!.id, direction: "earlier" }] }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    assert.equal(w.store.getBundle().productions.find((one) => one.meta.id === PRODUCTION)!.editorRequests.length, 0);

    await bindAll(w.lifecycle, prepared);
    const action = (await loaded(w.log)).actions[0]!;
    const request = await readEditorRequest(w.store, PRODUCTION, action.authority.id);
    assert.equal(request?.actionId, action.actionId);
    assert.equal(request?.status, "pending");
    const preparedTimeline = w.store.getBundle().productions.find((one) => one.meta.id === PRODUCTION)!.timeline;
    assert.equal(
      preparedTimeline?.status === "ready" ? preparedTimeline.timeline.revision : null,
      timeline.revision,
    );

    const result = await decide(w.lifecycle, w.log, action);
    assert.equal(result.status, "completed");
    assert.equal((await readEditorRequest(w.store, PRODUCTION, action.authority.id))?.status, "accepted");
  });

  it("updates authored world metadata only after its card is approved", async () => {
    const w = await setup();
    const metadata = currentReceipt(w.store, "world-metadata");
    const artDirection = currentReceipt(w.store, "art-direction");
    const oneTurn = turn(w.conversationId, w.entryContext, {
      receipts: [metadata, artDirection],
      actions: [{
        kind: "world-metadata",
        changes: { logline: "The drowned city answers at slack water.", tone: null },
        checkReceiptIds: [metadata.id, artDirection.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);

    assert.notEqual(w.store.getBundle().meta.logline, "The drowned city answers at slack water.");
    const action = (await loaded(w.log)).actions[0]!;
    assert.equal(action.shown.body.family, "authored-diff");
    if (action.shown.body.family === "authored-diff") {
      assert.deepEqual(action.shown.body.fields.map((field) => field.label), ["Logline", "Tone"]);
    }

    const result = await decide(w.lifecycle, w.log, action);
    assert.equal(result.status, "completed");
    assert.equal(w.store.getBundle().meta.logline, "The drowned city answers at slack water.");
    assert.equal(w.store.getBundle().meta.tone, undefined);
  });

  it("does not prepare or commit an unchanged metadata action", async () => {
    const w = await setup();
    const metadata = currentReceipt(w.store, "world-metadata");
    const artDirection = currentReceipt(w.store, "art-direction");
    const before = w.store.getBundle().meta;
    const oneTurn = turn(w.conversationId, w.entryContext, {
      receipts: [metadata, artDirection],
      actions: [{
        kind: "world-metadata",
        changes: { name: before.name },
        checkReceiptIds: [metadata.id, artDirection.id],
      }],
    });
    const [prepared] = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, [prepared!]);

    await assert.rejects(() => w.lifecycle.bindIntent(prepared!.intent, prepared!.payload));
    assert.deepEqual(w.store.getBundle().meta, before);
    assert.equal((await loaded(w.log)).actions.length, 0);
  });

  it("requires the art-direction read used to derive metadata consequences", async () => {
    const w = await setup();
    const metadata = currentReceipt(w.store, "world-metadata");
    const oneTurn = turn(w.conversationId, w.entryContext, {
      receipts: [metadata],
      actions: [{
        kind: "world-metadata",
        changes: { tone: "storm-lit" },
        checkReceiptIds: [metadata.id],
      }],
    });

    assert.throws(
      () => prepareWorldChatActions(w.store, w.lifecycle, oneTurn),
      /requires a complete current art-direction read/,
    );
  });

  it("fences a direct metadata commit inside the store queue", async () => {
    const w = await setup();
    const metadata = currentReceipt(w.store, "world-metadata");
    const artDirection = currentReceipt(w.store, "art-direction");
    const oneTurn = turn(w.conversationId, w.entryContext, {
      receipts: [metadata, artDirection],
      actions: [{
        kind: "world-metadata",
        changes: { tone: "storm-lit" },
        checkReceiptIds: [metadata.id, artDirection.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const action = (await loaded(w.log)).actions[0]!;

    let release!: () => void;
    let entered!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const blocker = w.store.ownedWrite(async () => {
      entered();
      await held;
    });
    await started;
    const concurrent = w.store.updateWorldMetadata({ genre: "changed in front of the approval" }, "test");
    const adapter = worldChatActionAdapters(w.store, w.gate, NOW)
      .find((candidate) => candidate.actionKind === "world-chat-world-metadata")!;
    const executing = adapter.execute(action);
    release();
    await blocker;
    await concurrent;
    const result = await executing;

    assert.equal(result.status, "stale");
    assert.notEqual(w.store.getBundle().meta.tone, "storm-lit");
  });

  it("stages and accepts a Canon amendment through ProposalManager", async () => {
    const w = await setup();
    const canon = currentReceipt(w.store, "canon");
    const sheets = currentReceipt(w.store, "sheets");
    const before = w.store.getBundle().canon.find((entry) => entry.id === "CANON-001")!.body;
    const oneTurn = turn(w.conversationId, w.entryContext, {
      receipts: [canon, sheets],
      actions: [{
        kind: "canon",
        change: { operation: "amend", entryId: "CANON-001", changes: { statement: "The bells answer only at slack water." } },
        checkReceiptIds: [canon.id, sheets.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);

    assert.equal(w.store.getBundle().canon.find((entry) => entry.id === "CANON-001")!.body, before);
    const action = (await loaded(w.log)).actions[0]!;
    assert.equal(action.authority.kind, "proposal-manager");
    const proposal = await w.gate.readManifest(action.authority.id);
    assert.deepEqual(proposal.decision, {
      mode: "attended",
      owner: { kind: "world-chat", conversationId: w.conversationId },
    });
    const result = await decide(w.lifecycle, w.log, action);
    assert.equal(result.status, "completed");
    assert.equal(
      w.store.getBundle().canon.find((entry) => entry.id === "CANON-001")!.body,
      "The bells answer only at slack water.",
    );
  });

  it("does not duplicate a retired sheet into another retired record", async () => {
    const w = await setup();
    await w.store.retire("locations/the-vigil.md", "test");
    const sheets = currentReceipt(w.store, "sheets");
    const canon = currentReceipt(w.store, "canon");
    const oneTurn = turn(w.conversationId, w.entryContext, {
      receipts: [sheets, canon],
      actions: [{
        kind: "sheet",
        change: { operation: "duplicate", sheetType: "location", sheetId: "the-vigil", newName: "The Vigil Copy" },
        checkReceiptIds: [sheets.id, canon.id],
      }],
    });
    const [prepared] = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, [prepared!]);

    await assert.rejects(() => w.lifecycle.bindIntent(prepared!.intent, prepared!.payload));
    assert.equal(
      (await w.gate.listOpen()).some((proposal) => proposal.source === `world-chat-action:${prepared!.intent.actionId}`),
      false,
    );
    assert.equal(w.store.getBundle().sheets.some((sheet) => sheet.id === "the-vigil-copy"), false);
  });

  it("fences all Canon inputs inside proposal acceptance", async (t) => {
    const w = await setup();
    const canon = currentReceipt(w.store, "canon");
    const sheets = currentReceipt(w.store, "sheets");
    const before = w.store.getBundle().canon.find((entry) => entry.id === "CANON-001")!.body;
    const oneTurn = turn(w.conversationId, w.entryContext, {
      receipts: [canon, sheets],
      actions: [{
        kind: "canon",
        change: { operation: "amend", entryId: "CANON-001", changes: { statement: "This must not land." } },
        checkReceiptIds: [canon.id, sheets.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const action = (await loaded(w.log)).actions[0]!;

    let release!: () => void;
    let entered!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const blocker = w.store.ownedWrite(async () => {
      entered();
      await held;
    });
    await started;
    // retire reads the file before joining the write queue. Wait for admission so disk speed
    // cannot reverse the intended ordering between that edit and proposal acceptance.
    let queued!: () => void;
    const retirementQueued = new Promise<void>((resolve) => { queued = resolve; });
    const commit = w.store.commit.bind(w.store);
    t.mock.method(w.store, "commit", (...args: Parameters<typeof commit>) => {
      const result = commit(...args);
      if (args[0].kind === "retire") queued();
      return result;
    });
    const concurrent = w.store.retire("locations/the-vigil.md", "test");
    await retirementQueued;
    const adapter = worldChatActionAdapters(w.store, w.gate, NOW)
      .find((candidate) => candidate.actionKind === "world-chat-canon")!;
    const executing = adapter.execute(action);
    release();
    await blocker;
    await concurrent;
    const result = await executing;

    assert.equal(result.status, "stale");
    assert.equal(w.store.getBundle().canon.find((entry) => entry.id === "CANON-001")!.body, before);
    assert.equal(
      (await w.gate.listOpen()).some((proposal) => proposal.id === action.authority.id),
      false,
      "a stale card cannot leave a separately approvable proposal behind",
    );
  });

  it("refuses rather than auto-confirming proposal consequences that changed after review", async () => {
    const w = await setup();
    const art = currentReceipt(w.store, "art-direction");
    const before = w.store.getBundle().artDirection.description;
    const oneTurn = turn(w.conversationId, w.entryContext, {
      receipts: [art],
      actions: [{
        kind: "art-direction",
        changes: { description: "Painterly salt-air naturalism." },
        checkReceiptIds: [art.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const action = (await loaded(w.log)).actions[0]!;
    await writeFile(
      join(w.store.dir, ".proposals", action.authority.id, "ripple.json"),
      `${JSON.stringify({ computedAt: AT, governing: false, items: [] }, null, 2)}\n`,
    );

    const result = await decide(w.lifecycle, w.log, action);

    assert.equal(result.status, "stale");
    assert.equal(w.store.getBundle().artDirection.description, before);
    assert.equal((await w.gate.listOpen()).some((proposal) => proposal.id === action.authority.id), false);
  });

  it("names retirement consequences and retires without deleting history", async () => {
    const w = await setup();
    const sheets = currentReceipt(w.store, "sheets");
    const canon = currentReceipt(w.store, "canon");
    const oneTurn = turn(w.conversationId, w.entryContext, {
      receipts: [sheets, canon],
      actions: [{
        kind: "sheet-retire",
        sheetType: "location",
        sheetId: "the-vigil",
        checkReceiptIds: [sheets.id, canon.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);

    const action = (await loaded(w.log)).actions[0]!;
    assert.equal(action.shown.body.family, "destructive");
    if (action.shown.body.family === "destructive") {
      assert.equal(action.shown.body.undoAvailable, true);
      assert.ok(action.shown.body.retained.some((item) => /history/i.test(item)));
      assert.ok(action.shown.body.dependentChanges.length > 0);
    }
    assert.notEqual(w.store.getBundle().sheets.find((sheet) => sheet.id === "the-vigil")!.retired, true);
    const result = await decide(w.lifecycle, w.log, action);
    assert.equal(result.status, "completed");
    assert.equal(w.store.getBundle().sheets.find((sheet) => sheet.id === "the-vigil")!.retired, true);
    const completed = (await loaded(w.log)).actions[0]!;
    assert.deepEqual(
      completed.undo && { kind: completed.undo.kind, id: completed.undo.id },
      { kind: "sheet-version", id: `location:the-vigil:v${action.authorityRevision}` },
    );
  });

  it("lands a key-art-only change and restores embedded art-direction history", async () => {
    const w = await setup();
    await mkdir(join(w.store.dir, "build"), { recursive: true });
    await writeFile(
      join(w.store.dir, "build", "build.json"),
      `${JSON.stringify({ blueprint: { keyArt: { subject: "Legacy founding brief", characters: [] } } }, null, 2)}\n`,
    );
    assert.equal((await readKeyArtBrief(w.store.dir))?.subject, "Legacy founding brief");

    const art = currentReceipt(w.store, "art-direction");
    const intentTurn = turn(w.conversationId, w.entryContext, {
      receipts: [art],
      actions: [{
        kind: "art-direction",
        changes: { keyArtIntent: { subject: "Maren beneath the bells", characters: ["Maren Kest"] } },
        checkReceiptIds: [art.id],
      }],
    });
    const preparedIntent = prepareWorldChatActions(w.store, w.lifecycle, intentTurn);
    await appendTurn(w.log, intentTurn, preparedIntent);
    await bindAll(w.lifecycle, preparedIntent);
    const intentResult = await decide(w.lifecycle, w.log, (await loaded(w.log)).actions[0]!);
    assert.equal(intentResult.status, "completed");
    assert.equal(w.store.getBundle().artDirection.keyArtIntent?.subject, "Maren beneath the bells");
    assert.equal((await readKeyArtBrief(w.store.dir))?.subject, "Maren beneath the bells");

    const clearArt = currentReceipt(w.store, "art-direction");
    const clearTurn = turn(w.conversationId, w.entryContext, {
      receipts: [clearArt],
      actions: [{ kind: "art-direction", changes: { keyArtIntent: null }, checkReceiptIds: [clearArt.id] }],
    });
    const preparedClear = prepareWorldChatActions(w.store, w.lifecycle, clearTurn);
    await appendTurn(w.log, clearTurn, preparedClear);
    await bindAll(w.lifecycle, preparedClear);
    const clearResult = await decide(w.lifecycle, w.log, (await loaded(w.log)).actions.at(-1)!);
    assert.equal(clearResult.status, "completed");
    assert.equal(w.store.getBundle().artDirection.keyArtIntent, null);
    assert.equal(await readKeyArtBrief(w.store.dir), null, "an explicit clear must not revive the founding brief");

    const restoredArt = currentReceipt(w.store, "art-direction");
    const restoreTurn = turn(w.conversationId, w.entryContext, {
      receipts: [restoredArt],
      actions: [{ kind: "art-direction-restore", version: 2, checkReceiptIds: [restoredArt.id] }],
    });
    const preparedRestore = prepareWorldChatActions(w.store, w.lifecycle, restoreTurn);
    await appendTurn(w.log, restoreTurn, preparedRestore);
    await bindAll(w.lifecycle, preparedRestore);
    const restoreAction = (await loaded(w.log)).actions.at(-1)!;
    assert.equal(restoreAction.shown.body.family, "authored-diff");
    const restoreResult = await decide(w.lifecycle, w.log, restoreAction);
    assert.equal(restoreResult.status, "completed");
    assert.equal(w.store.getBundle().artDirection.description, "Cold-water realism");
    assert.ok(w.store.getBundle().artDirection.version > 5);
  });

  it("keeps a host-picked artifact path out of the card, receipt, and conversation log", async () => {
    let selected = "";
    let pickerCalls = 0;
    const w = await setup({ kind: "world" }, {
      pickFiles: async () => {
        pickerCalls += 1;
        return [selected];
      },
    });
    await mkdir(join(w.store.dir, ".staging"), { recursive: true });
    selected = join(w.store.dir, ".staging", "private-host-artifact.txt");
    await writeFile(selected, "The bells answer at slack water.");
    const artifacts = currentReceipt(w.store, "artifacts");
    const oneTurn = turn(w.conversationId, w.entryContext, {
      receipts: [artifacts],
      actions: [{
        kind: "artifact-import",
        source: "files",
        links: ["CANON-001"],
        checkReceiptIds: [artifacts.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);

    const action = (await loaded(w.log)).actions[0]!;
    assert.equal(pickerCalls, 0, "preparation must not open a host picker");
    assert.equal(action.shown.body.family, "host-action");
    assert.equal(JSON.stringify(action).includes("private-host-artifact.txt"), false);
    const result = await decide(w.lifecycle, w.log, action);
    assert.equal(result.status, "completed");
    assert.equal(pickerCalls, 1);
    assert.ok(w.store.getBundle().artifacts.some((artifact) => artifact.links.includes("CANON-001")));
    assert.equal(
      (await readFile(join(w.store.dir, ".conversations", w.conversationId, "events.jsonl"), "utf8"))
        .includes("private-host-artifact.txt"),
      false,
    );
  });

  it("completes a cancelled native chooser without changing its target", async () => {
    let pickerCalls = 0;
    const w = await setup({ kind: "world" }, {
      pickFiles: async () => {
        pickerCalls += 1;
        return [];
      },
    });
    const before = w.store.getBundle().artifacts.length;
    const artifacts = currentReceipt(w.store, "artifacts");
    const oneTurn = turn(w.conversationId, w.entryContext, {
      receipts: [artifacts],
      actions: [{ kind: "artifact-import", source: "files", links: [], checkReceiptIds: [artifacts.id] }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);

    const action = (await loaded(w.log)).actions.at(-1)!;
    assert.equal(pickerCalls, 0);
    assert.equal((await decide(w.lifecycle, w.log, action)).status, "cancelled");
    assert.equal(pickerCalls, 1);
    assert.equal(w.store.getBundle().artifacts.length, before);
  });

  it("defers pending reference image import to a path-free host action", async () => {
    let imports = 0;
    const w = await setup({ kind: "world" }, {
      importReferenceImage: async (target) => {
        imports += 1;
        assert.deepEqual(target, { surface: "staged-reference", key: "main-photo--maren-kest" });
        return { status: "completed", id: "staged-reference:main-photo--maren-kest" };
      },
    });
    const references = currentReceipt(w.store, "references");
    const oneTurn = turn(w.conversationId, w.entryContext, {
      receipts: [references],
      actions: [{
        kind: "reference-image-import",
        target: { surface: "staged-reference", key: "main-photo--maren-kest" },
        checkReceiptIds: [references.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);

    const action = (await loaded(w.log)).actions[0]!;
    assert.equal(action.shown.body.family, "host-action");
    assert.equal(imports, 0);
    assert.equal(JSON.stringify(action).includes("sourcePath"), false);
    assert.equal((await decide(w.lifecycle, w.log, action)).status, "completed");
    assert.equal(imports, 1);
  });

  it("selects pending key art through a separate typed result-use action", async () => {
    let selected = 0;
    const w = await setup({ kind: "world" }, {
      useWorldImage: async (candidateIndex) => {
        selected = candidateIndex;
        return true;
      },
    });
    await w.store.gateOp(async () => {
      const dir = join(w.store.dir, "incoming", "world-image");
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "candidate.png"), "candidate");
    });
    const references = currentReceipt(w.store, "references");
    const metadata = currentReceipt(w.store, "world-metadata");
    const oneTurn = turn(w.conversationId, w.entryContext, {
      receipts: [references, metadata],
      actions: [{
        kind: "reference-world-image-result-use",
        candidateIndex: 1,
        checkReceiptIds: [references.id, metadata.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);

    const action = (await loaded(w.log)).actions[0]!;
    assert.equal(action.shown.body.family, "take-review");
    assert.equal(selected, 0);
    assert.equal((await decide(w.lifecycle, w.log, action)).status, "completed");
    assert.equal(selected, 1);
  });

  it("uses the master-look authority and separately discards a staged reference", async () => {
    let selected = 0;
    let discarded = "";
    const w = await setup({ kind: "world" }, {
      useMasterLook: async (candidateIndex) => {
        selected = candidateIndex;
        return true;
      },
      discardReferenceImage: async (target) => {
        discarded = target.surface === "staged-reference" ? target.key : target.surface;
        return true;
      },
    });
    await w.store.gateOp(async () => {
      const master = join(w.store.dir, "incoming", "master-look");
      const staged = join(w.store.dir, "incoming", "staged-refs", "master-look");
      await mkdir(master, { recursive: true });
      await mkdir(staged, { recursive: true });
      await writeFile(join(master, "candidate.png"), "candidate");
      await writeFile(join(staged, "reference.png"), "reference");
    });
    const references = currentReceipt(w.store, "references");
    const art = currentReceipt(w.store, "art-direction");
    const oneTurn = turn(w.conversationId, w.entryContext, {
      receipts: [references, art],
      actions: [
        {
          kind: "reference-master-look-result-use",
          candidateIndex: 1,
          checkReceiptIds: [references.id, art.id],
        },
        {
          kind: "reference-image-discard",
          target: { surface: "staged-reference", key: "master-look" },
          checkReceiptIds: [references.id],
        },
      ],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);

    const actions = (await loaded(w.log)).actions;
    assert.equal(actions[0]!.authority.kind, "proposal-manager");
    assert.equal(actions[0]!.shown.body.family, "take-review");
    assert.equal(actions[1]!.shown.body.family, "destructive");
    assert.equal((await decide(w.lifecycle, w.log, actions[0]!)).status, "completed");
    assert.equal((await decide(w.lifecycle, w.log, actions[1]!)).status, "completed");
    assert.equal(selected, 1);
    assert.equal(discarded, "master-look");
  });

  it("cards voice cloning as a separate consented host gesture without reading a recording", async () => {
    let pickerCalls = 0;
    const w = await setup({ kind: "world" }, {
      pickFiles: async () => {
        pickerCalls += 1;
        return ["C:\\private\\speaker-recording.wav"];
      },
    });
    const sheets = currentReceipt(w.store, "sheets");
    const voices = currentReceipt(w.store, "voices");
    const oneTurn = turn(w.conversationId, w.entryContext, {
      receipts: [sheets, voices],
      actions: [{
        kind: "voice-clone",
        name: "Consented Speaker",
        description: "Low and measured",
        recordingGesture: "required",
        checkReceiptIds: [sheets.id, voices.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);

    const action = (await loaded(w.log)).actions[0]!;
    assert.equal(action.shown.body.family, "host-action");
    assert.match(action.shown.consequence, /biometric-like identity data/i);
    assert.match(action.shown.consequence, /informed consent/i);
    assert.equal(JSON.stringify(action).includes("speaker-recording.wav"), false);
    assert.equal(pickerCalls, 0);
  });

  it("refuses blocked generation before preparing either it or a valid sibling", async () => {
    const w = await setup();
    const metadata = currentReceipt(w.store, "world-metadata");
    const sheets = currentReceipt(w.store, "sheets");
    const art = currentReceipt(w.store, "art-direction");
    const references = currentReceipt(w.store, "references");
    const oneTurn = turn(w.conversationId, w.entryContext, {
      receipts: [metadata, sheets, art, references],
      actions: [{ kind: "world-metadata", changes: { tone: "Quiet" }, checkReceiptIds: [metadata.id, art.id] }, {
        kind: "voice-audition",
        sheetId: "maren-kest",
        voice: { provider: "voxa", model: "kokoro", voiceId: "test" },
        checkReceiptIds: [sheets.id, art.id, references.id],
      }],
    });
    const before = structuredClone(w.store.getBundle().meta);
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, oneTurn), /coordinator-owned.*quote/i);
    assert.deepEqual((await loaded(w.log)).actions, []);
    assert.deepEqual(w.store.getBundle().meta, before);
  });

  it("shows a durable main-photo card and queues only after approval, once", async () => {
    let queued = 0;
    const deps: WorldChatActionAdapterDeps = {};
    const w = await setup({ kind: "world" }, deps);
    Object.assign(deps, { generationQuotes: new GenerationQuotes(w.store, imageGenerationSource(w.store, {
      manifest: { manifestVersion: 1, generated: "2026-09-04", models: [{ id: "test-image", provider: "fal", capability: "image", displayName: "Test Image",
        accepts: { referenceImages: 4, startFrame: false, endFrame: false }, limits: {}, pricing: { kind: "perImage", microUsdPerImage: 40_000 } }] },
      settings: async () => null, freeze: input => input,
    }), { enqueue: async () => { queued++; }, jobs: () => [] }) });
    const receipts = ["sheets", "art-direction", "references"].map(read => currentReceipt(w.store, read as ArkeReadRequirement));
    const one = turn(w.conversationId, w.entryContext, { receipts, actions: [{ kind: "reference-generation", modelId: "test-image",
      request: { operation: "main-photo", sheetId: "maren-kest", prompt: "Salt-lit portrait", count: 1, identityReferenceIds: [] }, checkReceiptIds: receipts.map(receipt => receipt.id) }] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one, deps);
    await appendTurn(w.log, one, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions.at(-1)!;
    assert.equal(queued, 0);
    assert.equal(card.shown.body.family, "generation");
    if (card.shown.body.family !== "generation") return;
    assert.equal(card.shown.body.estimatedMicroUsd, 40_000);
    assert.ok(card.shown.body.quoteDigest);
    assert.match(card.shown.body.prompt, /Salt-lit portrait/);
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "queued");
    await decide(w.lifecycle, w.log, card);
    assert.equal(queued, 1);
  });

  it("creates exactly the precomputed production plan only after approval", async () => {
    const w = await setup();
    const productions = currentReceipt(w.store, "production-metadata");
    const series = currentReceipt(w.store, "series");
    const oneTurn = turn(w.conversationId, w.entryContext, {
      receipts: [productions, series],
      actions: [{
        kind: "production-create",
        production: {
          title: "Bell Watch Season One",
          medium: "video",
          productionKind: "microdrama",
          seriesTitle: "Bell Watch",
          frameRate: 25,
          defaults: { episodeCount: 8 },
        },
        checkReceiptIds: [productions.id, series.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    assert.equal(prepared[0]!.payload.kind, "world-chat-production-create");
    const payload = prepared[0]!.payload;
    if (payload.kind !== "world-chat-production-create") assert.fail("expected a production creation");
    assert.equal(payload.plan.production.id, "bell-watch-season-one");
    assert.equal(payload.plan.initialSeason?.defaults?.episodeCount, 8);
    assert.equal(payload.plan.series.operation, "create");
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);

    assert.equal(w.store.getBundle().productions.some((production) => production.meta.id === payload.plan.production.id), false);
    const card = (await loaded(w.log)).actions[0]!;
    assert.equal(card.shown.body.family, "command");
    assert.match(JSON.stringify(card.shown), /bell-watch-season-one/);
    assert.equal(card.shown.productionPreview?.kind, "production");
    if (card.shown.productionPreview?.kind !== "production") assert.fail("expected typed production preview");
    assert.equal(card.shown.productionPreview.episodes, 8);
    assert.equal(card.shown.productionPreview.frameRate, 25);
    assert.equal(w.store.getBundle().meta.schemaVersion, 62);

    const result = await decide(w.lifecycle, w.log, card);
    assert.equal(result.status, "completed");
    const production = w.store.getBundle().productions.find((candidate) => candidate.meta.id === payload.plan.production.id)!;
    assert.equal(production.meta.frameRate, 25);
    assert.equal(production.season?.defaults?.episodeCount, 8);
    assert.deepEqual(w.store.getBundle().series.find((candidate) => candidate.id === "bell-watch")?.seasons, [production.meta.id]);
  });

  it("shows an audio drama's card the plan it is created holding (SPEC-057 D-2)", async () => {
    const w = await setup();
    const productions = currentReceipt(w.store, "production-metadata");
    const series = currentReceipt(w.store, "series");
    const oneTurn = turn(w.conversationId, w.entryContext, {
      receipts: [productions, series],
      actions: [{ kind: "production-create", production: { title: "Low Water", medium: "story", productionKind: "audio-drama" }, checkReceiptIds: [productions.id, series.id] }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    const payload = prepared[0]!.payload;
    if (payload.kind !== "world-chat-production-create") assert.fail("expected a production creation");
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions[0]!;
    if (card.shown.body.family !== "command") assert.fail("expected a command card");
    assert.deepEqual(card.shown.body.commands.find(command => command.label === "Audio drama plan")?.detail,
      "6 episodes, about 25 minutes each · narrator, pilot and secrets not yet decided");
    assert.match(card.shown.body.expectedResult, /audio drama plan/);
    if (card.shown.productionPreview?.kind !== "production") assert.fail("expected typed production preview");
    assert.equal(card.shown.productionPreview.episodes, 6);
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    const drama = w.store.getBundle().productions.find(production => production.meta.id === payload.plan.production.id)!;
    assert.deepEqual(drama.audioDrama?.plan, { episodes: 6, minutes: 25, keptFromListener: [] }, "what was shown is what was written");
  });

  it("creates a soundtrack holding its album, the production it is for named on the card (SPEC-060 R-3, R-19)", async () => {
    const w = await setup();
    const productions = currentReceipt(w.store, "production-metadata");
    const series = currentReceipt(w.store, "series");
    const create = (production: { title: string; medium: "music"; productionKind: string; soundtrackFor?: string }) =>
      turn(w.conversationId, w.entryContext, { receipts: [productions, series], actions: [{ kind: "production-create", production, checkReceiptIds: [productions.id, series.id] }] });
    // As the dialog's create does: a soundtrack names what it is for.
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, create({ title: "The Bell Watch", medium: "music", productionKind: "soundtrack" })), /A soundtrack is for one of this world's productions/);
    const oneTurn = create({ title: "Saltlight Soundtrack", medium: "music", productionKind: "soundtrack", soundtrackFor: PRODUCTION });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    const payload = prepared[0]!.payload;
    if (payload.kind !== "world-chat-production-create") assert.fail("expected a production creation");
    await appendTurn(w.log, oneTurn, prepared);
    assert.ok((await readWorldMeta(w.store.dir)).schemaVersion < GUIDE_THEMES_SCHEMA_VERSION);
    await bindAll(w.lifecycle, prepared);
    // A build before music cards would open the world and lose the pending card (codex on PR 2190).
    assert.ok((await readWorldMeta(w.store.dir)).schemaVersion >= GUIDE_THEMES_SCHEMA_VERSION, "the world is raised before the plan is kept");
    const card = (await loaded(w.log)).actions[0]!;
    if (card.shown.body.family !== "command") assert.fail("expected a command card");
    assert.match(card.shown.body.commands.find((command) => command.label === "Album")?.detail ?? "", /^Soundtrack · for .+ · no tracks yet$/);
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    const made = w.store.getBundle().productions.find((production) => production.meta.id === payload.plan.production.id)!;
    assert.equal(made.meta.kind, "soundtrack");
    assert.deepEqual(made.music, { version: 1, loudness: -14, tracks: [], for: PRODUCTION }, "what was shown is what was written");
  });

  it("changes a music production's album through production-music cards, each checked against the album as it is (SPEC-060 R-19)", async () => {
    const w = await setup();
    const album = await createProduction(w.store, { title: "Songs of the Drowned Quarter", medium: "music", productionKind: "album" });
    const BELLS = "ar_01J8G0000000000000000000R1";
    const card = async (action: Extract<WorldChatActionTurn["actions"][number], { kind: "production-music" }>, receipts: WorldChatCheckReceipt[]) => {
      const oneTurn = turn(w.conversationId, w.entryContext, { receipts, actions: [{ ...action, checkReceiptIds: receipts.map((receipt) => receipt.id) }] });
      const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
      assert.equal(prepared[0]!.payload.kind, "world-chat-production-music");
      await appendTurn(w.log, oneTurn, prepared);
      await bindAll(w.lifecycle, prepared);
      return (await loaded(w.log)).actions.at(-1)!;
    };
    const metadata = () => currentReceipt(w.store, "production-metadata", album);

    // A track comes from the shelf, so the shelf is read as well as the album.
    const alone = metadata();
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, w.entryContext, {
      receipts: [alone],
      actions: [{ kind: "production-music", productionId: album, command: { kind: "add-track", artifactId: BELLS }, checkReceiptIds: [alone.id] }],
    })), /artifacts read/);
    const read = metadata();
    assert.ok((await readWorldMeta(w.store.dir)).schemaVersion < GUIDE_THEMES_SCHEMA_VERSION);
    const add = await card({ kind: "production-music", productionId: album, command: { kind: "add-track", artifactId: BELLS }, checkReceiptIds: [] }, [read, currentReceipt(w.store, "artifacts")]);
    assert.ok((await readWorldMeta(w.store.dir)).schemaVersion >= GUIDE_THEMES_SCHEMA_VERSION, "the world is raised before an album card is kept");
    assert.equal(add.shown.title, "Add a track to Songs of the Drowned Quarter");
    assert.equal(add.shown.permissionReason, "authored-change");
    assert.equal((await decide(w.lifecycle, w.log, add)).status, "completed");
    const record = () => w.store.getBundle().productions.find((production) => production.meta.id === album)!.music!;
    assert.deepEqual(record().tracks.map((track) => track.id), ["harbour-bells"]);

    // The album read before the track was added no longer says what the album is.
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, w.entryContext, {
      receipts: [read],
      actions: [{ kind: "production-music", productionId: album, command: { kind: "remove-track", trackId: "harbour-bells" }, checkReceiptIds: [read.id] }],
    })), /no longer current/);

    // Lyrics are Arke's own words, set on the track when the person approves them.
    const lyrics = await card({ kind: "production-music", productionId: album, command: { kind: "update-track", trackId: "harbour-bells", title: "Saltmouth Bells", lyrics: "[verse]\nRing them low" }, checkReceiptIds: [] }, [metadata()]);
    if (lyrics.shown.body.family !== "command") assert.fail("expected a command card");
    assert.deepEqual(lyrics.shown.body.commands.map((command) => command.label), ["Title", "Lyrics"]);
    assert.equal((await decide(w.lifecycle, w.log, lyrics)).status, "completed");
    assert.deepEqual([record().tracks[0]!.title, record().tracks[0]!.lyrics], ["Saltmouth Bells", "[verse]\nRing them low"]);

    // Lyrics longer than a card's line are shown whole, over as many lines as they need (codex on PR 2190).
    const long = Array.from({ length: 350 }, (_, index) => `[verse]\nThe bell rope ${index} hauls the harbour under`).join("\n");
    assert.ok(long.length > 12_000 && long.length <= 20_000);
    const whole = await card({ kind: "production-music", productionId: album, command: { kind: "update-track", trackId: "harbour-bells", lyrics: long }, checkReceiptIds: [] }, [metadata()]);
    if (whole.shown.body.family !== "command") assert.fail("expected a command card");
    const shown = whole.shown.body.commands.filter((command) => command.label.startsWith("Lyrics"));
    assert.ok(shown.length > 1 && shown.every((command) => (command.detail ?? "").length <= 4_000));
    assert.equal(shown.map((command) => command.detail).join(""), long, "what is approved is what is written");
    assert.equal((await decide(w.lifecycle, w.log, whole)).status, "completed");
    assert.equal(record().tracks[0]!.lyrics, long);

    // An order that changes nothing is refused as its card is prepared.
    await assert.rejects(card({ kind: "production-music", productionId: album, command: { kind: "reorder-tracks", order: ["harbour-bells"] }, checkReceiptIds: [] }, [metadata()]), /could not prepare this action/);
    const remove = await card({ kind: "production-music", productionId: album, command: { kind: "remove-track", trackId: "harbour-bells" }, checkReceiptIds: [] }, [metadata()]);
    assert.equal((await decide(w.lifecycle, w.log, remove)).status, "completed");
    assert.deepEqual(record().tracks, []);
  });

  it("refuses a book's overview or prose style for an audio drama (SPEC-057 R-82)", async () => {
    const w = await setup();
    const drama = await createProduction(w.store, { title: "Low Water", medium: "story", productionKind: "audio-drama" });
    const story = currentReceipt(w.store, "story", drama);
    for (const action of [
      { kind: "production-overview" as const, productionId: drama, changes: { logline: "A bell lies." }, checkReceiptIds: [story.id] },
      { kind: "production-prose-style" as const, productionId: drama, changes: { pov: "close third" }, checkReceiptIds: [story.id] },
    ]) {
      assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, w.entryContext, { receipts: [story], actions: [action] })),
        /Low Water is an audio drama/);
    }
    const book = await createProduction(w.store, { title: "Undertow", medium: "story" });
    assert.equal(bookAuthoringRefusal(w.store.getBundle().productions.find(production => production.meta.id === book)), null);
  });

  it("refuses a prepared production creation after its world fences move instead of replanning", async () => {
    const w = await setup();
    const productions = currentReceipt(w.store, "production-metadata");
    const series = currentReceipt(w.store, "series");
    const oneTurn = turn(w.conversationId, w.entryContext, {
      receipts: [productions, series],
      actions: [{
        kind: "production-create",
        production: { title: "Fixed Identity", medium: "video" },
        checkReceiptIds: [productions.id, series.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    const payload = prepared[0]!.payload;
    if (payload.kind !== "world-chat-production-create") assert.fail("expected a production creation");
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions[0]!;

    await createProduction(w.store, { title: "Concurrent Production", medium: "video" });
    const result = await decide(w.lifecycle, w.log, card);
    assert.equal(result.reason, "stale");
    assert.equal(w.store.getBundle().productions.some((production) => production.meta.id === payload.plan.production.id), false);
  });

  it("stages production overview authorship through ProposalManager", async () => {
    const w = await setup();
    const episode = await createEpisode(w.store, { productionId: PRODUCTION, title: "Bell Watch" });
    const context = { kind: "episode" as const, productionId: PRODUCTION, episodeId: episode.episodeId };
    const story = currentReceipt(w.store, "story", PRODUCTION);
    const before = w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!.story?.logline;
    const openBefore = (await w.gate.listOpen()).length;
    const oneTurn = turn(w.conversationId, context, {
      receipts: [story],
      actions: [{
        kind: "production-overview",
        productionId: PRODUCTION,
        changes: { logline: "The drowned bell rings one night early." },
        checkReceiptIds: [story.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);

    assert.equal(w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!.story?.logline, before);
    const card = (await loaded(w.log)).actions[0]!;
    assert.equal(card.authority.kind, "proposal-manager");
    assert.equal((await w.gate.listOpen()).length, openBefore + 1);
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    assert.equal(
      w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!.story?.logline,
      "The drowned bell rings one night early.",
    );
  });

  it("requires the exact complete scene script and refuses reminted unchanged block ids", async () => {
    const w = await setup();
    const production = w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
    const scene = production.scenes[0]!;
    const sceneFile = production.sceneFiles[scene.id]!;
    const path = join(w.store.dir, "productions", PRODUCTION, "scenes", `${sceneFile}.json`);
    const record = JSON.parse(await readFile(path, "utf8"));
    record.script = { blocks: [{ id: "blk_opening", kind: "action", text: "Maren opens the ledger." }] };
    await w.store.ownedWrite(() => writeFile(path, `${JSON.stringify(record, null, 2)}\n`));
    const current = w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!
      .scenes.find((candidate) => candidate.id === scene.id)!;
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: current.id };
    const wrong = currentReceipt(w.store, "scenes", PRODUCTION);
    const reminted = current.script!.blocks.map((block, index) =>
      index === 0 ? { ...block, id: "blk_reminted" } : block);
    const action = {
      kind: "production-scene" as const,
      productionId: PRODUCTION,
      change: { operation: "replace-script" as const, sceneId: current.id, blocks: reminted },
      checkReceiptIds: [wrong.id],
    };
    assert.throws(
      () => prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, context, {
        receipts: [wrong],
        actions: [action],
      })),
      /complete current scenes read.*script/i,
    );

    // The whole scene's read holds the same script and counts too (issue 3230); a production-wide
    // read above still does not.
    const whole = currentReceipt(w.store, "scenes", `${PRODUCTION}:${current.id}`);
    const fromScene = prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, context, {
      receipts: [whole],
      actions: [{ ...action, checkReceiptIds: [whole.id] }],
    }));
    assert.equal(fromScene.length, 1);
    assert.ok(fromScene[0]!.intent.baseObservations.some(observation => observation.target === `${PRODUCTION}:${current.id}`));

    const script = currentReceipt(w.store, "scenes", `${PRODUCTION}:${current.id}:script`);
    const oneTurn = turn(w.conversationId, context, {
      receipts: [script],
      actions: [{ ...action, checkReceiptIds: [script.id] }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    // Its own reason, not "could not prepare" (issue 1883).
    await assert.rejects(bindAll(w.lifecycle, prepared), /unchanged script block blk_opening must keep its stable id/);
    assert.deepEqual(
      w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!
        .scenes.find((candidate) => candidate.id === current.id)!.script!.blocks,
      current.script!.blocks,
    );
    const corrected = turn(w.conversationId, context, { receipts: [script], actions: [{ ...action, checkReceiptIds: [script.id],
      change: { ...action.change, blocks: current.script!.blocks.map(block => ({ ...block, text: `${block.text} The bell rings.` })) } }] });
    const valid = prepareWorldChatActions(w.store, w.lifecycle, corrected);
    await appendTurn(w.log, corrected, valid); await bindAll(w.lifecycle, valid);
    const card = (await loaded(w.log)).actions.find(one => one.actionId === valid[0]!.intent.actionId)!;
    assert.equal(card.shown.productionPreview?.kind, "scene");
    if (card.shown.productionPreview?.kind !== "scene") assert.fail("expected frozen screenplay preview");
    assert.deepEqual(card.shown.productionPreview.before!.script!.blocks, current.script!.blocks);
    assert.match(card.shown.productionPreview.after.script!.blocks[0]!.text, /The bell rings/);
    assert.equal((await w.adapters.find(adapter => adapter.actionKind === card.actionKind)!.validate(card)).ok, true);
    assert.equal(card.status, "pending", "preview validation grants no execution permission");
  });

  it("adapts a scene's script and its Score on one card, the Score kept to the new blocks (epic 3511 slice 8)", async () => {
    const w = await setup();
    const production = w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
    const scene = production.scenes[0]!;
    const sceneFile = production.sceneFiles[scene.id]!;
    const path = join(w.store.dir, "productions", PRODUCTION, "scenes", `${sceneFile}.json`);
    const record = JSON.parse(await readFile(path, "utf8"));
    // A line the adaptation lets go of, with a stave on it that must not outlive it.
    record.script = { blocks: [{ id: "blk_old", kind: "dialogue", speaker: "maren-kest", text: "Is it the bell?" }] };
    record.score = { lines: { blk_old: { playing: "to ask" } } };
    // Written as a scene write would be, a version on: its history is the version before.
    record.version += 1;
    await w.store.ownedWrite(() => writeFile(path, `${JSON.stringify(record, null, 2)}\n`));
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: scene.id };
    const script = currentReceipt(w.store, "scenes", `${PRODUCTION}:${scene.id}:script`);
    const blocks = [
      { id: "blk_ledger", kind: "action" as const, text: "Maren opens the ledger to the 14th." },
      { id: "blk_added-bells", kind: "dialogue" as const, speaker: "maren-kest", text: "Six bells. Not seven." },
    ];
    const score = {
      goingIn: "The bells have stopped.",
      beats: { bt_ledger: { from: "blk_ledger", turn: "doubt → dread", feel: "held breath" } },
      lines: { "blk_added-bells": { playing: "to deny it", body: "low, to herself" } },
      locks: [{ kind: "light" as const, text: "The lamp the only light" }],
    };
    const adapt = turn(w.conversationId, context, { receipts: [script], actions: [{
      kind: "production-scene" as const, productionId: PRODUCTION, checkReceiptIds: [script.id],
      change: { operation: "replace-script" as const, sceneId: scene.id, blocks, score },
    }] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, adapt);
    await appendTurn(w.log, adapt, prepared); await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions.find(one => one.actionId === prepared[0]!.intent.actionId)!;
    if (card.shown.productionPreview?.kind !== "scene") assert.fail("expected the adapted scene on the card");
    assert.deepEqual(card.shown.productionPreview.after.score?.beats, [{ id: "bt_ledger", from: "blk_ledger", turn: "doubt → dread", feel: "held breath" }]);
    const decided = await decide(w.lifecycle, w.log, card);
    assert.equal(decided.status, "completed");
    const written = w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!.scenes.find((candidate) => candidate.id === scene.id)!;
    assert.deepEqual(written.script?.blocks.map((block) => block.id), ["blk_ledger", "blk_added-bells"]);
    assert.deepEqual(written.score?.lines, { "blk_added-bells": { playing: "to deny it", body: "low, to herself" } });
    assert.equal(written.score?.goingIn, "The bells have stopped.");
    assert.ok(w.store.getBundle().meta.schemaVersion >= 175, "the world is raised past builds that would drop the scene");

    // A stave for a line the new script does not hold is refused by the line, and nothing is written.
    const after = currentReceipt(w.store, "scenes", `${PRODUCTION}:${scene.id}:script`);
    const wrong = turn(w.conversationId, context, { receipts: [after], actions: [{
      kind: "production-scene" as const, productionId: PRODUCTION, checkReceiptIds: [after.id],
      change: { operation: "replace-script" as const, sceneId: scene.id, blocks, score: { lines: { blk_gone: { playing: "to go" } } } },
    }] });
    const refused = prepareWorldChatActions(w.store, w.lifecycle, wrong);
    await appendTurn(w.log, wrong, refused);
    await assert.rejects(bindAll(w.lifecycle, refused), /blk_gone is not a line of this scene's script/);
  });

  it("clears a scene's location alone, keeping its time of day and tone (issue 3153)", async () => {
    const w = await setup();
    const production = w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
    const scene = production.scenes[0]!;
    assert.deepEqual(scene.inherits, { location: "the-vigil", timeOfDay: "dusk", tone: "quiet dread" });
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: scene.id };
    const scenes = currentReceipt(w.store, "scenes", `${PRODUCTION}:${scene.id}`);
    const action = (inherits: Record<string, string | null>) => ({
      kind: "production-scene" as const,
      productionId: PRODUCTION,
      change: { operation: "edit" as const, sceneId: scene.id, changes: { inherits } },
      checkReceiptIds: [scenes.id],
    });
    // The empty slug Arke sent twice is still refused, by the schema, with the clearing word beside it.
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, context, { receipts: [scenes], actions: [action({ location: "" })] })), /location/);
    const oneTurn = turn(w.conversationId, context, { receipts: [scenes], actions: [action({ location: null })] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions[0]!;
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    const after = w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!
      .scenes.find((candidate) => candidate.id === scene.id)!;
    assert.deepEqual(after.inherits, { timeOfDay: "dusk", tone: "quiet dread" });
  });

  it("refuses a production frame-rate card after a timeline exists", async () => {
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const w = await setup(context);
    await assembleStory(w.store, PRODUCTION);
    const metadata = currentReceipt(w.store, "production-metadata", PRODUCTION);
    const series = currentReceipt(w.store, "series");
    const timeline = currentReceipt(w.store, "timeline", PRODUCTION);
    const oneTurn = turn(w.conversationId, context, {
      receipts: [metadata, series, timeline],
      actions: [{
        kind: "production-metadata",
        productionId: PRODUCTION,
        changes: { frameRate: 25 },
        checkReceiptIds: [metadata.id, series.id, timeline.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await assert.rejects(bindAll(w.lifecycle, prepared), /could not prepare/i);
    assert.equal(
      w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!.meta.frameRate,
      undefined,
    );
  });

  it("updates production metadata atomically after approval", async () => {
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const w = await setup(context);
    const metadata = currentReceipt(w.store, "production-metadata", PRODUCTION);
    const series = currentReceipt(w.store, "series");
    const timeline = currentReceipt(w.store, "timeline", PRODUCTION);
    const oneTurn = turn(w.conversationId, context, {
      receipts: [metadata, series, timeline],
      actions: [{
        kind: "production-metadata",
        productionId: PRODUCTION,
        changes: { title: "Saltlight: Bell Watch", aspect: "2:1", frameRate: 25 },
        checkReceiptIds: [metadata.id, series.id, timeline.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    assert.notEqual(
      w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!.meta.title,
      "Saltlight: Bell Watch",
    );

    const card = (await loaded(w.log)).actions[0]!;
    assert.equal(card.shown.body.family, "authored-diff");
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    const production = w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
    assert.equal(production.meta.title, "Saltlight: Bell Watch");
    assert.equal(production.meta.aspect, "2:1");
    assert.equal(production.meta.frameRate, 25);
  });

  it("prepares a look card without a timeline read: only a frame-rate change needs one (0.5.133)", async () => {
    // Gold on Gold's timeline holds 3,171 entries read twenty at a time; asked to set the film's look,
    // Arke stopped at the first page and could not write the card.
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const w = await setup(context);
    await assembleStory(w.store, PRODUCTION);
    const metadata = currentReceipt(w.store, "production-metadata", PRODUCTION);
    const series = currentReceipt(w.store, "series");
    const lookTurn = turn(w.conversationId, context, {
      receipts: [metadata, series],
      actions: [{ kind: "production-metadata", productionId: PRODUCTION,
        changes: { look: { preset: "naturalistic-drama", camera: { kind: "handheld" } } }, checkReceiptIds: [metadata.id, series.id] }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, lookTurn);
    await appendTurn(w.log, lookTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions[0]!;
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    assert.equal(w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!.meta.look?.camera?.kind, "handheld");

    const freshMetadata = currentReceipt(w.store, "production-metadata", PRODUCTION);
    const freshSeries = currentReceipt(w.store, "series");
    const rateTurn = turn(w.conversationId, context, {
      receipts: [freshMetadata, freshSeries],
      actions: [{ kind: "production-metadata", productionId: PRODUCTION, changes: { frameRate: 25 }, checkReceiptIds: [freshMetadata.id, freshSeries.id] }],
    });
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, rateTurn), /requires a complete current timeline read/,
      "a frame-rate change still needs the timeline read");
  });

  it("shows a look change on its own row beside another field's, and writes it on approval (design turn 287)", async () => {
    // A title and a look's grade words changed on one card: the look's summary reads alike before
    // and after, so its row must be added whatever else changes (codex on PR 3302).
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const w = await setup(context);
    await updateProductionMetadata(w.store, PRODUCTION, { look: { camera: { kind: "handheld" }, grade: { words: "35 mm" } } },
      { source: "test", requestId: "act_01J8E0000000000000000000F1", precondition: () => null });
    const metadata = currentReceipt(w.store, "production-metadata", PRODUCTION);
    const series = currentReceipt(w.store, "series");
    const timeline = currentReceipt(w.store, "timeline", PRODUCTION);
    const oneTurn = turn(w.conversationId, context, {
      receipts: [metadata, series, timeline],
      actions: [{
        kind: "production-metadata",
        productionId: PRODUCTION,
        changes: { title: "Saltlight: Bell Watch", look: { camera: { kind: "handheld" }, grade: { words: "35 mm, a little under, grain" } } },
        checkReceiptIds: [metadata.id, series.id, timeline.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions[0]!;
    const body = card.shown.body as { family: string; fields: Array<{ label: string; before: string; after: string }> };
    assert.deepEqual(body.fields.map((field) => field.label).sort(), ["Look", "Title"]);
    assert.match(body.fields.find((field) => field.label === "Look")!.after, /details changed/);
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    assert.equal(w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!.meta.look?.grade?.words,
      "35 mm, a little under, grain");
  });

  it("restores a scene snapshot through the existing version authority", async () => {
    const w = await setup();
    const production = w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
    const scene = production.scenes[0]!;
    const originalTitle = scene.title;
    await applySceneEdits(w.store, {
      entryContext: { kind: "scene", productionId: PRODUCTION, sceneId: scene.id },
      edits: [{ kind: "rename", title: "Changed before restore" }],
      baseVersion: scene.version,
    });
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: scene.id };
    const current = currentReceipt(w.store, "scenes", `${PRODUCTION}:${scene.id}`);
    const oneTurn = turn(w.conversationId, context, {
      receipts: [current],
      actions: [{
        kind: "production-scene-restore",
        productionId: PRODUCTION,
        sceneId: scene.id,
        version: scene.version,
        checkReceiptIds: [current.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions[0]!;
    assert.match(card.shown.title, /restore/i);
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    const restored = w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!
      .scenes.find((candidate) => candidate.id === scene.id)!;
    assert.equal(restored.title, originalTitle);
    assert.equal(restored.version, scene.version + 2);
  });

  it("scopes production style to Production Chat and writes it only after approval", async () => {
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const w = await setup(context);
    const production = currentReceipt(w.store, "production-metadata", PRODUCTION);
    const art = currentReceipt(w.store, "art-direction");
    const oneTurn = turn(w.conversationId, context, {
      receipts: [production, art],
      actions: [{
        kind: "production-style",
        productionId: PRODUCTION,
        style: "Bleached salt print",
        checkReceiptIds: [production.id, art.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    assert.notEqual(
      w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!.meta.styleOverride,
      "Bleached salt print",
    );
    // A shot's prompt never has the style pasted in (SPEC-012 R-14); the card promised a music
    // video's frames a look they were then drawn without (issue 3188).
    assert.deepEqual((await loaded(w.log)).actions[0]!.shown.ripples, [
      "Shot prompts Arke writes from now on use this style; it is not added to frame or clip prompts.",
      "Accepted assets remain pinned.",
    ]);

    const result = await decide(w.lifecycle, w.log, (await loaded(w.log)).actions[0]!);
    assert.equal(result.status, "completed");
    assert.equal(
      w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!.meta.styleOverride,
      "Bleached salt print",
    );

    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, context, {
      receipts: [currentReceipt(w.store, "production-metadata", PRODUCTION), currentReceipt(w.store, "art-direction")],
      actions: [{
        kind: "production-style",
        productionId: "another-production",
        style: "Wrong scope",
        checkReceiptIds: [],
      }],
    })), /another production's style/i);
  });

  // Issue 3187: a frame a run landed while the card waited moved the art-direction read with the
  // look still at its version, and the card went stale on Approve with nothing it read changed.
  it("keeps a production style card when only work around the look changes (issue 3187)", async () => {
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const w = await setup(context);
    const prepare = async (style: string) => {
      const production = currentReceipt(w.store, "production-metadata", PRODUCTION);
      const art = currentReceipt(w.store, "art-direction");
      const oneTurn = turn(w.conversationId, context, {
        receipts: [production, art],
        actions: [{ kind: "production-style", productionId: PRODUCTION, style, checkReceiptIds: [production.id, art.id] }],
      });
      const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
      await appendTurn(w.log, oneTurn, prepared);
      await bindAll(w.lifecycle, prepared);
      return (await loaded(w.log)).actions.find((card) => card.actionId === prepared[0]!.intent.actionId)!;
    };
    const card = await prepare("Bleached salt print");
    const look = structuredClone(w.store.getBundle().artDirection);
    // A picture lands, as a frame run's does, and another production takes a style of its own.
    const frame = join(w.store.dir, "frame.png");
    await writeFile(frame, encodePng(solidImage(4, 4, [12, 34, 56, 255])));
    await fileArtifact(w.store, { sourcePath: frame });
    await setProductionStyle(w.store, "the-ledger-of-nights", "Ink wash");
    const after = w.store.getBundle().artDirection;
    assert.equal(after.version, look.version);
    assert.notDeepEqual(after.reach, look.reach, "the picture and the other style move what the look reaches");
    assert.notDeepEqual(after.overrides, look.overrides);
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    assert.equal(w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!.meta.styleOverride, "Bleached salt print");

    // The look itself still fences the card.
    const next = await prepare("Ink and salt");
    const path = join(w.store.dir, "art-direction", "art-direction.json");
    const raw = await readFile(path, "utf8");
    await w.store.commit({ kind: "art-direction", source: "concurrent-editor", files: [{
      path: "art-direction/art-direction.json", action: "replace", baseHash: `sha256:${createHash("sha256").update(raw).digest("hex")}`,
      content: JSON.stringify({ ...JSON.parse(raw), description: "Concurrent description" }),
    }] });
    assert.equal(w.store.getBundle().artDirection.description, "Concurrent description");
    assert.equal((await decide(w.lifecycle, w.log, next)).status, "stale");
    assert.match((await loaded(w.log)).actions.find((card) => card.actionId === next.actionId)!.statusDetail ?? "", /art-direction changed/);
  });

  it("keeps another production's guest out of Production Chat resource actions", async () => {
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const w = await setup(context);
    const path = join(w.store.dir, "characters", "maren-kest.md");
    const raw = await readFile(path, "utf8");
    await w.store.ownedWrite(() => writeFile(path, raw.replace("type: character\n", "type: character\nproduction: another-production\n")));
    const sheets = currentReceipt(w.store, "sheets");
    const voices = currentReceipt(w.store, "voices");
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, context, {
      receipts: [sheets, voices],
      actions: [{
        kind: "voice-assignment",
        sheetType: "character",
        sheetId: "maren-kest",
        voice: null,
        checkReceiptIds: [sheets.id, voices.id],
      }],
    })), /another production's cast or references/i);
  });

  it("reviews an immutable voice clip through the production take authority", async () => {
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const w = await setup(context);
    const takeId = "tk_01J8F0000000000000000000V1";
    const landed = `productions/${PRODUCTION}/incoming/voice-review/voice.wav`;
    await mkdir(join(w.store.dir, "productions", PRODUCTION, "incoming", "voice-review"), { recursive: true });
    await writeFile(join(w.store.dir, landed), "voice-bytes");
    const job: Job = {
      id: "jb_01J8F0000000000000000000V1",
      idempotencyKey: "01J8F1000000000000000000V1",
      worldId: w.store.worldId,
      productionId: PRODUCTION,
      target: { kind: "voice-line", id: "sh_12", coversShots: ["sh_12"] },
      capability: "voice-tts",
      provider: "local",
      model: "studio-voice",
      params: { text: "The bells answer.", voiceId: "vale" },
      estimatedMicroUsd: 0,
      status: "succeeded",
      providerJobId: null,
      attempt: 1,
      landing: { dir: `productions/${PRODUCTION}/incoming/voice-review` },
      landedFiles: [landed],
      error: null,
      createdAt: AT,
      updatedAt: AT,
    };
    assert.equal((await recordTakesFromJob(w.store, job, 0))[0]?.id, takeId);

    const takes = currentReceipt(w.store, "takes", PRODUCTION);
    const sheets = currentReceipt(w.store, "sheets");
    const oneTurn = turn(w.conversationId, context, {
      receipts: [takes, sheets],
      actions: [{
        kind: "voice-clip-review",
        productionId: PRODUCTION,
        takeId,
        review: { decision: "accept", shotId: "sh_12" },
        checkReceiptIds: [takes.id, sheets.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);

    const action = (await loaded(w.log)).actions[0]!;
    assert.equal(action.shown.body.family, "take-review");
    assert.equal(
      w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!.reviews.some((review) => review.takeId === takeId),
      false,
    );
    const result = await decide(w.lifecycle, w.log, action);
    assert.equal(result.status, "completed");
    const production = w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
    assert.equal(production.reviews.find((review) => review.takeId === takeId)?.decision, "accept");
    assert.equal(production.selections["sh_12"]?.acceptedTakeId, takeId);
  });

  it("applies one semantic scene command only after approval", async () => {
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const w = await setup(context);
    const before = w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!
      .scenes.find((scene) => scene.id === context.sceneId)!;
    const receipt = currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`);
    const description = "Maren hears the submerged bell answer from below.";
    const oneTurn = turn(w.conversationId, context, {
      receipts: [receipt],
      actions: [{
        kind: "production-scene-command",
        productionId: PRODUCTION,
        sceneId: context.sceneId,
        command: { kind: "edit-shot", shotId: "sh_12", change: { description } },
        checkReceiptIds: [receipt.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);

    assert.notEqual(orderedShots(before)[0]!.description, description);
    const card = (await loaded(w.log)).actions[0]!;
    assert.equal(card.shown.body.family, "command");
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    const after = w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!
      .scenes.find((scene) => scene.id === context.sceneId)!;
    assert.equal(orderedShots(after)[0]!.description, description);
    assert.equal(after.version, before.version + 1);
  });

  it("offers Arke's spotting as Spot scene N, each lane counted, and lands every cue as Arke's (turn 294, step 3)", async () => {
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const w = await setup(context);
    const scene = () => w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!.scenes.find((candidate) => candidate.id === context.sceneId)!;
    const take = "tk_01J8E0000000000000000000T1";
    const receipt = currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`);
    const oneTurn = turn(w.conversationId, context, { receipts: [receipt], actions: [{
      kind: "production-scene-command", productionId: PRODUCTION, sceneId: context.sceneId, checkReceiptIds: [receipt.id],
      command: { kind: "set-score", score: { spots: {
        sp_bell: { lane: "effect", takeId: take, atSec: 2.5, what: "Bronze bell struck under water", loud: "soft", near: "far", offScreen: true },
        sp_room: { lane: "room", takeId: take, atSec: 0, what: "Harbour wind against a stone wall" },
        sp_music: { lane: "music", takeId: take, atSec: 0, none: true },
      } } },
    }] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions[0]!;
    assert.equal(card.shown.title, `Spot scene ${scene().number}`);
    if (card.shown.body.family !== "command") assert.fail("expected a command card");
    assert.deepEqual(card.shown.body.commands, [{ label: "Effects", detail: "1" }, { label: "Room", detail: "1" }, { label: "Music", detail: "None" }]);
    if (card.shown.productionPreview?.kind !== "scene") assert.fail("expected the scene as the card would leave it");
    assert.deepEqual(card.shown.productionPreview.after.score?.spots?.map((spot) => spot.by), ["arke", "arke", "arke"], "the waiting card shows them as Arke's");
    assert.equal(scene().score?.spots, undefined, "nothing is spotted before approval");
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    assert.deepEqual(scene().score?.spots?.map((spot) => [spot.id, spot.by]), [["sp_music", "arke"], ["sp_room", "arke"], ["sp_bell", "arke"]]);
  });

  it("dresses a shot from its card with a look it read off get_production, and refuses one she cannot wear (issue 3178)", async () => {
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const w = await setup(context);
    await acceptCharacterLook(w.store, "maren-kest", { id: "storm-oilskin", file: "looks/storm-oilskin.png", kind: "costume",
      prompt: "Storm oilskin, salt-stiff, collar up", takeId: "tk_01J8E0000000000000000000T3", artDirectionVersion: 3 });
    const read = productionRecord(w.store.getBundle(), PRODUCTION) as { cast?: Array<{ sheetId: string; name: string; looks: Array<{ id: string; name: string; kind: string }> }> };
    assert.deepEqual(read.cast?.find((member) => member.sheetId === "maren-kest")?.looks, [{ id: "storm-oilskin", name: "Storm oilskin, salt-stiff, collar up", kind: "costume" }]);
    const dress = (lookId: string) => {
      const receipt = currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`);
      return turn(w.conversationId, context, { receipts: [receipt], actions: [{
        kind: "production-scene-command", productionId: PRODUCTION, sceneId: context.sceneId,
        command: { kind: "edit-shot", shotId: "sh_12", change: { looks: [{ sheetId: "maren-kest", lookId }] } }, checkReceiptIds: [receipt.id],
      }] });
    };
    // A look id she has no costume for is refused while the turn is read, in words Arke can act on.
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, dress("council-coat")), /not one of Maren Kest's costumes/);

    const oneTurn = dress("storm-oilskin");
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions.find((action) => action.actionId === prepared[0]!.intent.actionId)!;
    if (card.shown.productionPreview?.kind !== "scene") assert.fail("expected the resulting shot list");
    assert.deepEqual(orderedShots(card.shown.productionPreview.after).find((shot) => shot.id === "sh_12")!.looks, [{ sheetId: "maren-kest", lookId: "storm-oilskin" }]);
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    const after = w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!.scenes.find((scene) => scene.id === context.sceneId)!;
    assert.deepEqual(orderedShots(after).find((shot) => shot.id === "sh_12")!.looks, [{ sheetId: "maren-kest", lookId: "storm-oilskin" }]);
  });

  it("turns a reverse shot to its own view from its card, read off get_production's places (issue 3367)", async () => {
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const w = await setup(context);
    const view = (id: string, name: string, at: string) => ({
      id, name, file: `takes/${id}/view.png`, sourceTakeId: "tk_01J8F3K2QW9VZX4N7M0RTYB6HC", sheetVersion: 2, artDirectionVersion: 1, acceptedAt: at, status: "active",
    });
    // The Vigil with two sides, as accepting its views leaves its kit.
    await commitReferenceRecord(w.store, [{ path: "references/the-vigil/kit.json", action: "create", baseHash: null, content: `${JSON.stringify({
      sheetId: "the-vigil", tiles: [], establishingViewId: "lv_stair",
      locationViews: [view("lv_stair", "From the stair", "2026-08-01T09:00:00.000Z"), view("lv_rail", "From the rail", "2026-08-02T09:00:00.000Z")],
      compilations: [{ file: "location-sheet.png", format: "location-sheet", sheetVersion: 2, tiles: ["takes/lv_stair/view.png", "takes/lv_rail/view.png"], compiledAt: "2026-08-02T09:00:00.000Z", source: "local", accepted: true }],
    }, null, 2)}\n` }]);
    const read = productionRecord(w.store.getBundle(), PRODUCTION) as { places?: Array<{ sheetId: string; views: Array<{ id: string; name: string }> }> };
    const rail = read.places?.find((place) => place.sheetId === "the-vigil")?.views.find((entry) => entry.name === "From the rail");
    assert.equal(rail?.id, "lv_rail", "Arke finds the reverse by its name");
    const face = (viewId: string) => {
      const receipt = currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`);
      return turn(w.conversationId, context, { receipts: [receipt], actions: [{
        kind: "production-scene-command", productionId: PRODUCTION, sceneId: context.sceneId,
        command: { kind: "edit-shot", shotId: "sh_13", change: { view: { location: "the-vigil", viewId } } }, checkReceiptIds: [receipt.id],
      }] });
    };
    // A view the place does not have is refused while the turn is read, in words Arke can act on.
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, face("lv_nowhere")), /that view is not one of The Vigil's/);

    assert.ok(w.store.getBundle().meta.schemaVersion < SHOT_VIEW_SCHEMA_VERSION);
    const oneTurn = face("lv_rail");
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    // The card keeps the scene it would write, which is the view's first write.
    assert.equal(w.store.getBundle().meta.schemaVersion, SHOT_VIEW_SCHEMA_VERSION, "a build before views refuses the world rather than its conversation");
    const card = (await loaded(w.log)).actions.find((action) => action.actionId === prepared[0]!.intent.actionId)!;
    if (card.shown.productionPreview?.kind !== "scene") assert.fail("expected the resulting shot list");
    assert.deepEqual(orderedShots(card.shown.productionPreview.after).find((shot) => shot.id === "sh_13")!.view, { location: "the-vigil", viewId: "lv_rail" });
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    const after = w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!.scenes.find((scene) => scene.id === context.sceneId)!;
    assert.deepEqual(orderedShots(after).find((shot) => shot.id === "sh_13")!.view, { location: "the-vigil", viewId: "lv_rail" });
  });

  it("says how a shot is played from its card, and takes the note off again (issue 3449)", async () => {
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const w = await setup(context);
    const note = "Maren wants to be wrong: her grip eases on \"first\", then her head comes up.";
    const direct = (command: { change: { performance?: string }; clear?: Array<"performance"> }) => {
      const receipt = currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`);
      return turn(w.conversationId, context, { receipts: [receipt], actions: [{
        kind: "production-scene-command", productionId: PRODUCTION, sceneId: context.sceneId,
        command: { kind: "edit-shot", shotId: "sh_12", ...command }, checkReceiptIds: [receipt.id],
      }] });
    };
    const played = () => orderedShots(w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!.scenes.find((scene) => scene.id === context.sceneId)!)
      .find((shot) => shot.id === "sh_12")!.performance;

    assert.ok(w.store.getBundle().meta.schemaVersion < SHOT_PERFORMANCE_SCHEMA_VERSION);
    const oneTurn = direct({ change: { performance: note } });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    // The card keeps the scene it would write, which is the note's first write.
    assert.equal(w.store.getBundle().meta.schemaVersion, SHOT_PERFORMANCE_SCHEMA_VERSION, "a build before the note refuses the world rather than its conversation");
    const card = (await loaded(w.log)).actions.find((action) => action.actionId === prepared[0]!.intent.actionId)!;
    if (card.shown.productionPreview?.kind !== "scene") assert.fail("expected the resulting shot list");
    assert.equal(orderedShots(card.shown.productionPreview.after).find((shot) => shot.id === "sh_12")!.performance, note);
    assert.equal(played(), undefined, "nothing is written until the card is approved");
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    assert.equal(played(), note);

    const clearing = direct({ change: {}, clear: ["performance"] });
    const cleared = prepareWorldChatActions(w.store, w.lifecycle, clearing);
    await appendTurn(w.log, clearing, cleared);
    await bindAll(w.lifecycle, cleared);
    const clearCard = (await loaded(w.log)).actions.find((action) => action.actionId === cleared[0]!.intent.actionId)!;
    assert.equal((await decide(w.lifecycle, w.log, clearCard)).status, "completed");
    assert.equal(played(), undefined);
  });

  it("says where everyone is as a shot opens and ends from its card, raising the world with the card (issue 3453)", async () => {
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const w = await setup(context);
    const whereabouts = { opens: "@maren-kest at the rail, the lamp in her hand", ends: "@maren-kest at the rail, turning to the lamps" };
    const receipt = currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`);
    const oneTurn = turn(w.conversationId, context, { receipts: [receipt], actions: [{
      kind: "production-scene-command", productionId: PRODUCTION, sceneId: context.sceneId,
      command: { kind: "edit-shot", shotId: "sh_12", change: { whereabouts } }, checkReceiptIds: [receipt.id],
    }] });
    assert.ok(w.store.getBundle().meta.schemaVersion < SHOT_WHEREABOUTS_SCHEMA_VERSION);
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    // The card keeps the scene it would write, which is the notes' first write.
    assert.equal(w.store.getBundle().meta.schemaVersion, SHOT_WHEREABOUTS_SCHEMA_VERSION, "a build before the notes refuses the world rather than its conversation");
    const card = (await loaded(w.log)).actions.find((action) => action.actionId === prepared[0]!.intent.actionId)!;
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    const after = w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!.scenes.find((scene) => scene.id === context.sceneId)!;
    assert.deepEqual(orderedShots(after).find((shot) => shot.id === "sh_12")!.whereabouts, whereabouts);
  });

  it("refuses an old pending visual-facts card at approval without changing the scene", async () => {
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const w = await setup(context);
    const before = structuredClone(w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!.scenes.find((scene) => scene.id === context.sceneId)!);
    const receipt = currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`);
    const oneTurn = turn(w.conversationId, context, {
      receipts: [receipt], actions: [{ kind: "production-scene-command", productionId: PRODUCTION, sceneId: context.sceneId,
        command: { kind: "edit-shot", shotId: "sh_12", change: { description: "The lobby." } }, checkReceiptIds: [receipt.id] }],
    });
    const { intent, payload } = prepareWorldChatActions(w.store, w.lifecycle, oneTurn)[0]!;
    const legacy = WorldChatProductionSceneCommandActionSchema.parse({ ...payload, action: { ...oneTurn.actions[0],
      command: { kind: "edit-shot", shotId: "sh_12", change: { visualFacts: { onScreenCharacters: [], composition: "wide", confirmedAt: AT } } } } });
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, { ...oneTurn, actions: [legacy.action] }), /visual facts.*review/i, "a new card cannot be prepared through the same bypass");
    const oldPrepared = [{ payload: legacy, intent: w.lifecycle.createIntent({
      conversationId: intent.conversationId, turnId: intent.turnId, worldId: intent.worldId, productionId: intent.productionId,
      actionKind: intent.actionKind, targets: intent.targets, payload: legacy, baseObservations: intent.baseObservations, createdAt: intent.createdAt,
    }) }];
    await appendTurn(w.log, oneTurn, oldPrepared);
    await bindAll(w.lifecycle, oldPrepared);
    const card = (await loaded(w.log)).actions[0]!;
    const refused = await decide(w.lifecycle, w.log, card);
    assert.equal(refused.disposition, "refused");
    assert.match(refused.detail ?? "", /visual facts.*review/i);
    assert.deepEqual(w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!.scenes.find((scene) => scene.id === context.sceneId), before);
    assert.equal((await decide(w.lifecycle, w.log, (await loaded(w.log)).actions[0]!, "deny")).status, "denied", "the old card can still be dismissed safely");
  });

  it("refuses chat duplicates that would inherit reviewed visual facts, including an old pending card", async () => {
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const w = await setup(context);
    const duplicate = { kind: "production-scene-command" as const, productionId: PRODUCTION, sceneId: context.sceneId, command: { kind: "duplicate-shot" as const, shotId: "sh_12" } };
    const initialReceipt = currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`);
    assert.equal(prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, context, { receipts: [initialReceipt], actions: [{ ...duplicate, checkReceiptIds: [initialReceipt.id] }] })).length, 1, "shots without visual facts can still be duplicated from chat");
    const production = w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
    const scene = production.scenes.find((candidate) => candidate.id === context.sceneId)!;
    await applySceneCommand(w.store, { productionId: PRODUCTION, sceneId: scene.id, sceneFile: production.sceneFiles[scene.id]!, baseVersion: scene.version,
      command: { kind: "edit-shot", shotId: "sh_12", change: { visualFacts: { onScreenCharacters: [], composition: "wide", confirmedAt: AT } } } });
    const before = structuredClone(w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!.scenes.find((candidate) => candidate.id === context.sceneId)!);
    const receipt = currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`);
    const action = { ...duplicate, checkReceiptIds: [receipt.id] };
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, context, { receipts: [receipt], actions: [action] })), /copy visual facts.*review/i);
    const one = turn(w.conversationId, context, { receipts: [receipt], actions: [{ ...action, command: { kind: "edit-shot", shotId: "sh_12", change: { description: "The lobby." } } }] });
    const { intent, payload } = prepareWorldChatActions(w.store, w.lifecycle, one)[0]!;
    const legacy = WorldChatProductionSceneCommandActionSchema.parse({ ...payload, action });
    const prepared = [{ payload: legacy, intent: w.lifecycle.createIntent({ conversationId: intent.conversationId, turnId: intent.turnId, worldId: intent.worldId, productionId: intent.productionId,
      actionKind: intent.actionKind, targets: intent.targets, payload: legacy, baseObservations: intent.baseObservations, createdAt: intent.createdAt }) }];
    await appendTurn(w.log, one, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions[0]!;
    const refused = await decide(w.lifecycle, w.log, card);
    assert.equal(refused.disposition, "refused");
    assert.match(refused.detail ?? "", /copy visual facts.*review/i);
    assert.deepEqual(w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!.scenes.find((candidate) => candidate.id === context.sceneId), before);
    assert.equal((await decide(w.lifecycle, w.log, card, "deny")).status, "denied");
  });

  it("stales a legacy authored-change Bench handoff before it can authorize generation", async () => {
    let opened = 0;
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const w = await setup(context, store => ({ productionGenerationQuotes: quotedProduction(store, () => { opened++; }) }));
    const scene = currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`);
    const takes = currentReceipt(w.store, "takes", PRODUCTION);
    const one = turn(w.conversationId, context, { receipts: [scene, takes], actions: [{ kind: "production-take-generation", productionId: PRODUCTION, sceneId: context.sceneId,
      target: { kind: "shot", shotId: "sh_12" }, mode: "image", checkReceiptIds: [scene.id, takes.id] }] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    await appendTurn(w.log, one, prepared);
    const { intent, payload } = prepared[0]!;
    const adapter = w.adapters.find((candidate) => candidate.actionKind === intent.actionKind)!;
    const authority = await adapter.prepare!({ intent, payload });
    const shown = { ...authority.shown, permissionReason: "authored-change" as const };
    const binding = ConversationActionBindingSchema.parse({ ...intent, authority: authority.authority, authorityRevision: authority.authorityRevision,
      previewDigest: conversationActionDigest(shown), shown, status: "pending", preparedAt: AT });
    await w.log.append({ type: "action.prepared", binding }, { at: AT });
    const result = await decide(w.lifecycle, w.log, (await loaded(w.log)).actions[0]!);
    assert.equal(result.reason, "stale");
    assert.equal(result.status, "stale");
    assert.match(result.detail ?? "", /permission.*changed.*new card/i);
    assert.equal((await loaded(w.log)).actions[0]!.status, "stale", "the card is no longer permanently pending");
    assert.equal(opened, 0, "an obsolete permission label cannot run a handoff");
    const otherTurn = turn(w.conversationId, context, { receipts: [scene, takes], actions: one.actions });
    const otherPrepared = prepareWorldChatActions(w.store, w.lifecycle, otherTurn);
    await appendTurn(w.log, otherTurn, otherPrepared);
    const other = otherPrepared[0]!;
    const otherAuthority = await adapter.prepare!({ intent: other.intent, payload: other.payload });
    const wrongShown = { ...otherAuthority.shown, permissionReason: "host-file-access" as const };
    await w.log.append({ type: "action.prepared", binding: ConversationActionBindingSchema.parse({ ...other.intent, authority: otherAuthority.authority, authorityRevision: otherAuthority.authorityRevision,
      previewDigest: conversationActionDigest(wrongShown), shown: wrongShown, status: "pending", preparedAt: AT }) }, { at: AT });
    const wrongCard = (await loaded(w.log)).actions.at(-1)!;
    assert.equal((await decide(w.lifecycle, w.log, wrongCard)).reason, "authority-mismatch", "unrecognized permission changes still refuse");
    assert.equal(opened, 0);
    assert.equal((await decide(w.lifecycle, w.log, wrongCard, "deny")).status, "denied");
  });

  it("has a real approval adapter for each advertised conversation path", async () => {
    const w = await setup();
    const adapters = new Set(w.adapters.map((adapter) => adapter.actionKind));
    const channels: Record<string, string> = { bibleEdits: "world-chat-bible-edit", editorRequests: "world-chat-editor-request", sceneEdits: "world-chat-scene-edit", candidateOperations: "world-chat-proposal" };
    for (const descriptor of Object.values(ARKE_CLIENT_COMMAND_REGISTRY)) {
      if (descriptor.classification !== "supported-by-arke") continue;
      for (const path of descriptor.reachedBy) {
        const preparedKind = channels[path] ?? worldChatActionDescriptor(path)?.kind;
        assert.ok(preparedKind && adapters.has(preparedKind), `${descriptor.kind} reaches an adapter through ${path}`);
      }
    }
  });

  for (const status of ["authorized", "active"] as const) {
    it(`refuses a chat-driven shot deletion while its scene has an ${status} plan`, async () => {
      const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
      let active = false;
      let probed = false;
      const w = await setup(context, { activePlans: async (productionId) => {
        assert.equal(productionId, PRODUCTION);
        probed = true;
        return active ? [{ planId: "plan-live", sceneId: context.sceneId, status }] : [];
      } });
      const before = w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!
        .scenes.find((scene) => scene.id === context.sceneId)!;
      const receipt = currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`);
      const oneTurn = turn(w.conversationId, context, {
        receipts: [receipt],
        actions: [{ kind: "production-scene-command", productionId: PRODUCTION, sceneId: context.sceneId,
          command: { kind: "delete-shot", shotId: "sh_13" }, checkReceiptIds: [receipt.id] }],
      });
      const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn, w.actionDeps);
      await appendTurn(w.log, oneTurn, prepared);
      await bindAll(w.lifecycle, prepared);
      active = true;
      const card = (await loaded(w.log)).actions[0]!;
      assert.equal((await decide(w.lifecycle, w.log, card)).status, "failed");
      assert.ok(probed, "the command probes live plans after approval");
      // The blocker in the authority's words, not "The authority failed while executing" (issue 3135).
      assert.equal((await loaded(w.log)).actions[0]!.statusDetail, "A dispatch for this scene is still running (plan-live) — let it finish or cancel it.");
      const after = w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!
        .scenes.find((scene) => scene.id === context.sceneId)!;
      assert.deepEqual(after, before);
    });
  }

  it("compiles and exports boards through separate approved authorities", async () => {
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const w = await setup(context);
    const prepareBoard = (kind: "production-board-compile" | "production-board-export") => {
      const receipts = [
        currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`),
        currentReceipt(w.store, "takes", PRODUCTION),
        currentReceipt(w.store, "artifacts"),
      ];
      const oneTurn = turn(w.conversationId, context, {
        receipts,
        actions: [{
          kind,
          productionId: PRODUCTION,
          sceneId: context.sceneId,
          checkReceiptIds: receipts.map((receipt) => receipt.id),
        }],
      });
      return { oneTurn, prepared: prepareWorldChatActions(w.store, w.lifecycle, oneTurn) };
    };

    const compiled = prepareBoard("production-board-compile");
    await appendTurn(w.log, compiled.oneTurn, compiled.prepared);
    await bindAll(w.lifecycle, compiled.prepared);
    const compileCard = (await loaded(w.log)).actions[0]!;
    assert.equal(compileCard.shown.productionPreview?.kind, "scene");
    assert.equal((await decide(w.lifecycle, w.log, compileCard)).status, "completed");
    const compiledScene = w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!
      .scenes.find((scene) => scene.id === context.sceneId)!;
    assert.equal(compiledScene.board?.compiledAt, AT);

    const artifactCount = w.store.getBundle().artifacts.length;
    const exported = prepareBoard("production-board-export");
    await appendTurn(w.log, exported.oneTurn, exported.prepared);
    await bindAll(w.lifecycle, exported.prepared);
    const exportCard = (await loaded(w.log)).actions.at(-1)!;
    assert.equal(exportCard.shown.productionPreview?.kind, "scene");
    assert.equal(exportCard.shown.body.family, "host-action");
    assert.equal((await decide(w.lifecycle, w.log, exportCard)).status, "completed");
    const artifacts = w.store.getBundle().artifacts;
    assert.equal(artifacts.length, artifactCount + 1);
    assert.ok(artifacts.some((artifact) => artifact.kind === "board" && artifact.created === AT));
  });

  it("prepares a clip made outside for one shot or a run of them, and keeps a clip's fields off a still (2026-11-26)", async () => {
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const asked: unknown[] = [];
    const w = await setup(context, () => ({
      importProductionTake: async (action) => {
        asked.push(action);
        return { status: "completed", id: "tk_01M8CMP0RT0000000000000009", detail: "The clip was recorded, and one take a shot (2), cut where its picture cuts." };
      },
    }));
    const receipts = () => [currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`), currentReceipt(w.store, "takes", PRODUCTION)];
    const importing = (fields: Record<string, unknown>) => {
      const read = receipts();
      return turn(w.conversationId, context, { receipts: read,
        actions: [{ kind: "production-take-import", productionId: PRODUCTION, sceneId: context.sceneId, shotId: "sh_12", ...fields, checkReceiptIds: read.map((receipt) => receipt.id) }] });
    };
    const clipTurn = importing({ media: "clip", throughShotId: "sh_13", madeWith: "Wan 3.0 on another site", prompt: "A 9-second scene: two shots joined by a hard cut." });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, clipTurn);
    await appendTurn(w.log, clipTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions[0]!;
    assert.match(card.shown.title, /^Import a clip for shots \d+ to \d+$/);
    assert.match(card.shown.ripples.join(" "), /one take a shot, cut where its picture cuts.*Nothing is accepted or placed/);
    assert.equal(asked.length, 0, "nothing is picked or filed before approval");
    const decided = await decide(w.lifecycle, w.log, card);
    assert.equal(decided.status, "completed");
    assert.deepEqual(asked.map((action) => { const { checkReceiptIds: _receipts, ...rest } = action as Record<string, unknown>; return rest; }), [
      { kind: "production-take-import", productionId: PRODUCTION, sceneId: "sc_04", shotId: "sh_12", media: "clip", throughShotId: "sh_13",
        madeWith: "Wan 3.0 on another site", prompt: "A 9-second scene: two shots joined by a hard cut." }]);
    // A still has none of a clip's fields, a run of shots runs forwards, and a shelf file is a video.
    const refused = async (fields: Record<string, unknown>, says: RegExp) => {
      const next = importing(fields), nextPrepared = prepareWorldChatActions(w.store, w.lifecycle, next);
      await appendTurn(w.log, next, nextPrepared);
      await assert.rejects(bindAll(w.lifecycle, nextPrepared), says);
    };
    await refused({ madeWith: "a camera" }, /madeWith is for a clip/);
    await refused({ media: "clip", shotId: "sh_13", throughShotId: "sh_12" }, /not a later shot/);
    await refused({ media: "clip", artifactId: "ar_01M8CMP0RT0000000000000009" }, /not a video on the shelf/);
    assert.equal(asked.length, 1);
  });

  it("imports an unselected take and dispatches quoted production generation only after approval", async () => {
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    let imported = 0;
    let dispatched = 0;
    let actionStore: WorldStore;
    const w = await setup(context, store => ({
      importProductionTake: async (action, mutation) => {
        imported += 1;
        const takeId = `tk_${mutation.requestId.slice(4)}` as const;
        const take = await recordUploadedShotFrameTake(
          actionStore,
          action.productionId,
          action.shotId,
          "approved-import.png",
          encodePng(solidImage(4, 4, [20, 40, 60, 255])),
          { takeId, ...mutation },
        );
        return { status: "completed", id: take.id };
      },
      productionGenerationQuotes: quotedProduction(store, () => { dispatched++; }),
    }));
    actionStore = w.store;
    const selectedBefore = w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!
      .selections["sh_12"]?.acceptedTakeId;
    const importReceipts = [
      currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`),
      currentReceipt(w.store, "takes", PRODUCTION),
    ];
    const importTurn = turn(w.conversationId, context, {
      receipts: importReceipts,
      actions: [{
        kind: "production-take-import",
        productionId: PRODUCTION,
        sceneId: context.sceneId,
        shotId: "sh_12",
        checkReceiptIds: importReceipts.map((receipt) => receipt.id),
      }],
    });
    const importPrepared = prepareWorldChatActions(w.store, w.lifecycle, importTurn);
    await appendTurn(w.log, importTurn, importPrepared);
    await bindAll(w.lifecycle, importPrepared);
    const importCard = (await loaded(w.log)).actions[0]!;
    assert.equal(imported, 0);
    assert.equal(JSON.stringify(importCard).includes("approved-import.png"), false);
    assert.equal((await decide(w.lifecycle, w.log, importCard)).status, "completed");
    const importedTakeId = `tk_${importCard.actionId.slice(4)}`;
    const afterImport = w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!;
    assert.equal(imported, 1);
    assert.ok(afterImport.takes.some((take) => take.id === importedTakeId));
    assert.equal(afterImport.selections["sh_12"]?.acceptedTakeId, selectedBefore);

    const generationReceipts = [
      currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`),
      currentReceipt(w.store, "takes", PRODUCTION),
    ];
    const generationTurn = turn(w.conversationId, context, {
      receipts: generationReceipts,
      actions: [{
        kind: "production-take-generation",
        productionId: PRODUCTION,
        sceneId: context.sceneId,
        target: { kind: "shot", shotId: "sh_12" },
        mode: "video",
        retakeOf: importedTakeId,
        instruction: "Keep the bell reflection stable.",
        checkReceiptIds: generationReceipts.map((receipt) => receipt.id),
      }],
    });
    const generationPrepared = prepareWorldChatActions(w.store, w.lifecycle, generationTurn);
    await appendTurn(w.log, generationTurn, generationPrepared);
    await bindAll(w.lifecycle, generationPrepared);
    const generationCard = (await loaded(w.log)).actions.at(-1)!;
    assert.equal(generationCard.shown.body.family, "generation");
    assert.equal(generationCard.shown.permissionReason, "spend-and-compute");
    if (generationCard.shown.body.family === "generation") assert.ok(generationCard.shown.body.estimatedMicroUsd! > 0);
    assert.equal(dispatched, 0);
    assert.equal((await decide(w.lifecycle, w.log, generationCard)).status, "queued");
    assert.equal(dispatched, 1);
    await decide(w.lifecycle, w.log, generationCard);
    assert.equal(dispatched, 1, "repeated approval does not dispatch again");
    assert.equal(w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!
      .selections["sh_12"]?.acceptedTakeId, selectedBefore);
  });

  it("refuses to approve a production-take card whose quote expired, in those words, and dispatches nothing (issue 3387)", async () => {
    // Fifteen cards prepared at 04:27 were approved at 15:01. The expiry was found only while
    // executing, and the card failed with "The authority failed while executing the approved action."
    let now = AT;
    let dispatched = 0;
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const w = await setup(context, store => ({ productionGenerationQuotes: quotedProduction(store, () => { dispatched++; }) }), undefined, () => now);
    const receipts = [currentReceipt(w.store, "scenes", `${PRODUCTION}:sc_04`), currentReceipt(w.store, "takes", PRODUCTION)];
    const one = turn(w.conversationId, context, { receipts, actions: [{ kind: "production-take-generation", productionId: PRODUCTION,
      sceneId: "sc_04", target: { kind: "shot", shotId: "sh_12" }, mode: "video", checkReceiptIds: receipts.map(r => r.id) }] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    await appendTurn(w.log, one, prepared); await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions.at(-1)!;
    assert.equal(card.status, "pending");
    assert.ok(card.availableDecisions.includes("approve"), "a fresh quote can be approved");
    now = new Date(Date.parse(AT) + 16 * 60_000).toISOString();
    const decided = await decide(w.lifecycle, w.log, card);
    assert.equal(decided.disposition, "refused");
    assert.equal(decided.reason, "validation-refused");
    assert.equal(decided.detail, "This generation quote expired. Prepare a fresh card.");
    const after = (await loaded(w.log)).actions.at(-1)!;
    assert.equal(after.status, "pending", "nothing was approved");
    assert.equal(after.decision, undefined);
    assert.equal(dispatched, 0);
  });

  it("Select prepares one fenced review without accepting, refuses another purchase and remains stale after a selection change", async () => {
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const w = await setup(context, store => ({ productionGenerationQuotes: quotedProduction(store, () => {}) }));
    const receipts = [currentReceipt(w.store, "scenes", `${PRODUCTION}:sc_04`), currentReceipt(w.store, "takes", PRODUCTION)];
    const one = turn(w.conversationId, context, { receipts, actions: [{ kind: "production-take-generation", productionId: PRODUCTION,
      sceneId: "sc_04", target: { kind: "shot", shotId: "sh_12" }, mode: "video", checkReceiptIds: receipts.map(r => r.id) }] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    await appendTurn(w.log, one, prepared); await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions.at(-1)!;
    await decide(w.lifecycle, w.log, card);
    const source = (await loaded(w.log)).actions.at(-1)!;
    const quotes = w.actionDeps.productionGenerationQuotes!;
    const work = (await quotes.project(source))!;
    const production = w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!;
    const take = production.takes.find(t => t.kind === "clip" && t.coversShots.includes("sh_12"))!;
    const jobs: Job[] = [{ id: take.jobId!, idempotencyKey: work.jobKeys[0]!, worldId: w.store.worldId, productionId: PRODUCTION,
      target: { kind: "shot", id: "sh_12" }, capability: "video", provider: "fal", model: "test-model", params: {}, estimatedMicroUsd: 40_000,
      status: "succeeded", providerJobId: null, attempt: 1, error: null, createdAt: AT, updatedAt: AT }];
    const ports = { jobs: () => jobs, project: async (card: ConversationActionCard) => ({ ...card, generationWork: await quotes.project(card) }) };
    const input = { kind: "conversation-take-review-prepare" as const, worldId: w.store.worldId, conversationId: w.conversationId,
      sourceActionId: source.actionId, takeId: take.id, shotId: "sh_12", requestId: ulid(), expectedConversationSeq: (await loaded(w.log)).seq };
    const before = structuredClone(production.selections), reviewCount = production.reviews.length;
    const [first, duplicate] = await Promise.all([prepareConversationTakeReview(w.store, w.lifecycle, input, ports), prepareConversationTakeReview(w.store, w.lifecycle, input, ports)]);
    assert.equal(first.actionId, duplicate.actionId);
    assert.equal((await prepareConversationTakeReview(w.store, w.lifecycle, input, ports)).actionId, first.actionId, "replay reads the bound review before testing the old sequence");
    assert.deepEqual(w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!.selections, before);
    assert.equal(w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!.reviews.length, reviewCount);
    assert.equal(first.shown.body.family, "take-review");
    await assert.rejects(prepareConversationTakeReview(w.store, w.lifecycle, { ...input, shotId: "sh_13" }, ports), /another review/);
    jobs[0]!.idempotencyKey = ulid();
    await assert.rejects(prepareConversationTakeReview(w.store, w.lifecycle, { ...input, requestId: ulid(), expectedConversationSeq: (await loaded(w.log)).seq }, ports), /another generation/);
    jobs[0]!.idempotencyKey = work.jobKeys[0]!;
    assert.equal((await decide(w.lifecycle, w.log, first, "deny")).status, "denied");
    assert.deepEqual(w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!.selections, before);
    const second = await prepareConversationTakeReview(w.store, w.lifecycle, { ...input, requestId: ulid(), expectedConversationSeq: (await loaded(w.log)).seq }, ports);
    assert.equal((await decide(w.lifecycle, w.log, second)).status, "completed");
    assert.equal(w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!.selections.sh_12!.acceptedTakeId, take.id);
    const third = await prepareConversationTakeReview(w.store, w.lifecycle, { ...input, requestId: ulid(), expectedConversationSeq: (await loaded(w.log)).seq }, ports);
    // Change the take read fence through the existing take authority, after the preview was shown.
    await recordUploadedShotFrameTake(w.store, PRODUCTION, "sh_12", "new.png", encodePng(solidImage(2, 2, [20, 40, 60, 255])));
    assert.equal((await decide(w.lifecycle, w.log, third)).reason, "stale");
  });

  it("reviews a Bench result before filing and clears only the approved shot frame", async () => {
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const deps: { productionTakeFiling?: ProductionTakeFiling } = {};
    const w = await setup(context, deps);
    const sessionId = newId("sess");
    const takeId = newId("tk");
    const bench = new BenchStore(sessionDir(w.store.dir, sessionId));
    await bench.create(sessionId, AT);
    await bench.append({ type: "takes-reserved", takes: [{ id: takeId, n: 1, requestId: "test", createdAt: AT,
      request: { mode: "image", brief: "An explored frame", provider: "fal", model: "test-image", references: [], keyframes: [], params: { kind: "image", count: 1, aspect: "16:9" } } }] }, { at: AT });
    const mediaDir = join(w.store.dir, sessionMediaDir(sessionId, takeId));
    await mkdir(mediaDir, { recursive: true });
    await writeFile(join(mediaDir, "frame.png"), encodePng(solidImage(4, 4, [20, 40, 60, 255])));
    await bench.append({ type: "take-completed", takeId, media: { file: "frame.png", hash: "sha256:deadbeefdeadbeef" }, completedAt: AT }, { at: AT });
    deps.productionTakeFiling = new ProductionTakeFiling(w.store, { bench: async () => ({ session: (await bench.fold())!, store: bench }) });
    const prepare = async (kind: "production-take-file" | "production-shot-frame-clear") => {
      const receipts = [currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`), currentReceipt(w.store, "takes", PRODUCTION)];
      const action = ModelWorldChatActionSchema.parse({ kind, productionId: PRODUCTION, sceneId: context.sceneId, shotId: "sh_12",
        ...(kind === "production-take-file" ? { sessionId, takeId } : {}), checkReceiptIds: receipts.map(r => r.id) });
      const one = turn(w.conversationId, context, { receipts, actions: [action] });
      const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
      await appendTurn(w.log, one, prepared);
      await bindAll(w.lifecycle, prepared);
      return (await loaded(w.log)).actions.at(-1)!;
    };
    const before = structuredClone(w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!);
    const denied = await prepare("production-take-file");
    assert.equal(denied.shown.body.family, "take-review");
    assert.equal((await decide(w.lifecycle, w.log, denied, "deny")).status, "denied");
    assert.deepEqual(w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!.selections, before.selections);
    assert.equal((await bench.fold())!.takes[0]!.filedTakeIds, undefined);
    const card = await prepare("production-take-file");
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    const filed = w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!;
    const count = filed.takes.length;
    assert.ok(filed.selections.sh_12!.startFrameArtifactId);
    const video = filed.selections.sh_12!.acceptedTakeId;
    await decide(w.lifecycle, w.log, card);
    assert.equal(w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!.takes.length, count);
    const clear = await prepare("production-shot-frame-clear");
    assert.equal((await decide(w.lifecycle, w.log, clear)).status, "completed");
    const after = w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!;
    assert.equal(after.selections.sh_12!.startFrameArtifactId, null);
    assert.equal(after.selections.sh_12!.acceptedTakeId, video);
    assert.equal(after.takes.length, count);
  });

  it("describes only current production pixels served to the review's own completed turn", async () => {
    const context = { kind: "takes" as const, productionId: PRODUCTION, sceneId: "sc_04", shotId: "sh_12" };
    const w = await setup(context), production = w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!;
    const png = encodePng(solidImage(2, 2, [20, 40, 60, 255]));
    const mediaHash = `sha256:${createHash("sha256").update(png).digest("hex")}`, seedId = newId("ar");
    const take = { ...production.takes.find(t => t.kind === "clip")!, id: newId("tk"), kind: "frame", media: "frame.png", mediaHash,
      startFrame: "artifacts/review-seed.png", params: { frameArtifact: { id: seedId, hash: mediaHash } } };
    await w.store.commit({ kind: "review-image-test", source: "test", raiseSchemaVersion: 54, files: [
      { path: "artifacts/review-seed.json", action: "create", baseHash: null, content: JSON.stringify({ id: seedId, kind: "image", file: "review-seed.png", hash: mediaHash,
        origin: { by: "user" }, links: [], created: AT }) },
      { path: `productions/${PRODUCTION}/takes/${take.id}/take.json`, action: "create", baseHash: null, content: JSON.stringify(take) },
      ...[`productions/${PRODUCTION}/takes/${take.id}/frame.png`, "artifacts/review-seed.png"].map(path =>
        ({ path, action: "create" as const, baseHash: null, encoding: "base64" as const, content: Buffer.from(png).toString("base64") })),
    ] });
    const leases = new QueryLeaseRegistry(() => w.store.worldId), runId = newId("run");
    const lease = leases.mint({ worldId: w.store.worldId, conversationId: w.conversationId, runId });
    const images = new ConversationImages(w.store, leases, { adapter: { imageInput: true, imageInputForSession: () => true,
      imageDestinationForSession: () => ({ provider: "test", local: true }) } as unknown as HarnessAdapter,
      allowed: async () => true, publish: async () => {} });
    images.start(runId, "test");
    const poster = (await images.read(lease, { kind: "production-take", productionId: PRODUCTION, takeId: take.id, frame: "poster" })).receipt;
    const seed = (await images.read(lease, { kind: "production-take", productionId: PRODUCTION, takeId: take.id, frame: "start-frame" })).receipt;
    const prepare = async (inspection: WorldChatCheckReceipt[], matchingRun = true) => {
      const read = currentReceipt(w.store, "takes", PRODUCTION);
      const one = turn(w.conversationId, context, { receipts: [read, ...inspection], actions: [{ kind: "production-take-review",
        productionId: PRODUCTION, takeId: take.id, review: { decision: "accept", shotId: "sh_12" }, checkReceiptIds: [read.id] }] });
      const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
      await appendTurn(w.log, one, prepared, matchingRun ? runId : newId("run"));
      await bindAll(w.lifecycle, prepared);
      const body = (await loaded(w.log)).actions.at(-1)!.shown.body;
      assert.equal(body.family, "take-review");
      return body.family === "take-review" ? body.reason ?? "" : "";
    };
    assert.match(await prepare([poster, seed]), /Take image and frozen start frame supplied/);
    assert.match(await prepare([seed]), /Frozen start frame only/);
    assert.match(await prepare([]), /Metadata-only/);
    assert.match(await prepare([poster], false), /Metadata-only/);
    await writeFile(join(w.store.dir, `productions/${PRODUCTION}/takes/${take.id}/frame.png`), encodePng(solidImage(2, 2, [80, 90, 100, 255])));
    assert.match(await prepare([poster]), /Metadata-only/);
  });

  it("accepts a board's pass across its shots in one card, each shot taking its own segment (issue 3405)", async () => {
    // A board made from a generation card lands as a pass and a segment per shot, none accepted,
    // and a pass cannot be accepted for one shot: chapter 2's 75 shots took a card each.
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const w = await setup(context);
    const landing = `productions/${PRODUCTION}/incoming/sc_04-board`;
    await mkdir(join(w.store.dir, landing), { recursive: true });
    await writeFile(join(w.store.dir, landing, "output-1.mp4"), Buffer.from("fake-mp4-bytes-fake-mp4-bytes"));
    const job: Job = {
      id: "jb_01J8E0000000000000000000B1", idempotencyKey: "01J8E1000000000000000000B1", worldId: w.store.worldId, productionId: PRODUCTION,
      target: { kind: "scene-pass", id: "sc_04", coversShots: ["sh_12", "sh_13", "sh_14"] }, capability: "video", provider: "fal", model: "seedance-2.0",
      params: { prompt: "the board prompt", shotPlan: [{ shotId: "sh_12", number: 12, startSec: 0, endSec: 6 }, { shotId: "sh_13", number: 13, startSec: 6, endSec: 12 },
        { shotId: "sh_14", number: 14, startSec: 12, endSec: 19.5 }], provenance: { canonRevision: 42, sheets: {} } },
      estimatedMicroUsd: 400000, status: "succeeded", providerJobId: "fal_b1", attempt: 1, landing: { dir: landing },
      landedFiles: [`${landing}/output-1.mp4`], error: null, createdAt: AT, updatedAt: AT,
    };
    const [pass, ...segments] = await recordTakesFromJob(w.store, job, null);
    const before = w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!.selections;
    const read = currentReceipt(w.store, "takes", PRODUCTION);
    const one = turn(w.conversationId, context, { receipts: [read], actions: [{ kind: "production-take-review", productionId: PRODUCTION,
      takeId: pass!.id, review: { decision: "accept", shotId: "sh_12" }, checkReceiptIds: [read.id] }] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    await appendTurn(w.log, one, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions.at(-1)!;
    assert.match(card.shown.consequence, /each of its 3 shots' own segments/);
    assert.equal(card.shown.body.family === "take-review" ? card.shown.body.shot : undefined, "shots 12–14");
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    const after = w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!;
    assert.deepEqual(["sh_12", "sh_13", "sh_14"].map((shotId) => after.selections[shotId]?.acceptedTakeId), segments.map((segment) => segment.id));
    assert.deepEqual(after.reviews.slice(-4).map((review) => [review.takeId, review.shotId ?? null]),
      [[pass!.id, null], ...segments.map((segment, index) => [segment.id, ["sh_12", "sh_13", "sh_14"][index]])], "the pass's own decision, then each member's");
    // Inside the board a member's start frame stays what it was; only the last seeds the next shot.
    assert.equal(after.selections["sh_12"]?.startFrameTakeId, before["sh_12"]?.startFrameTakeId);
    assert.equal(after.selections["sh_13"]?.startFrameTakeId ?? null, before["sh_13"]?.startFrameTakeId ?? null);
    assert.equal(after.selections["sh_14"]?.startFrameTakeId ?? null, before["sh_14"]?.startFrameTakeId ?? null);
    assert.equal(after.selections["sh_15"]?.startFrameTakeId, pass!.id);
  });

  it("cuts the frame a board ends on for the shot after it, as an accept anywhere else does (issue 3450)", async () => {
    // A board accepted from Arke's card recorded the decision and the selection and cut nothing,
    // so the next board had no last frame to open on, and only an accept made by hand filed one.
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const cut: Array<{ input: string; atSec: number | null }> = [];
    const w = await setup(context, { boundaryFrameMaker: { write: async (input, output, atSec) => {
      cut.push({ input, atSec });
      await writeFile(output, encodePng(solidImage(4, 4, [20, 40, 60, 255])));
      return { ok: true };
    } } });
    const landing = `productions/${PRODUCTION}/incoming/sc_04-board`;
    await mkdir(join(w.store.dir, landing), { recursive: true });
    await writeFile(join(w.store.dir, landing, "output-1.mp4"), Buffer.from("fake-mp4-bytes-fake-mp4-bytes"));
    const job: Job = {
      id: "jb_01J8E0000000000000000000B4", idempotencyKey: "01J8E1000000000000000000B4", worldId: w.store.worldId, productionId: PRODUCTION,
      target: { kind: "scene-pass", id: "sc_04", coversShots: ["sh_12", "sh_13", "sh_14"] }, capability: "video", provider: "higgsfield", model: "wan3_0",
      params: { prompt: "the board prompt", shotPlan: [{ shotId: "sh_12", number: 12, startSec: 0, endSec: 6 }, { shotId: "sh_13", number: 13, startSec: 6, endSec: 12 },
        { shotId: "sh_14", number: 14, startSec: 12, endSec: 19.5 }], provenance: { canonRevision: 42, sheets: {} } },
      estimatedMicroUsd: 400000, status: "succeeded", providerJobId: "hf_b4", attempt: 1, landing: { dir: landing },
      landedFiles: [`${landing}/output-1.mp4`], error: null, createdAt: AT, updatedAt: AT,
    };
    const [pass, ...segments] = await recordTakesFromJob(w.store, job, null);
    const read = currentReceipt(w.store, "takes", PRODUCTION);
    const one = turn(w.conversationId, context, { receipts: [read], actions: [{ kind: "production-take-review", productionId: PRODUCTION,
      takeId: pass!.id, review: { decision: "accept", shotId: "sh_12" }, checkReceiptIds: [read.id] }] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    await appendTurn(w.log, one, prepared);
    await bindAll(w.lifecycle, prepared);
    assert.equal((await decide(w.lifecycle, w.log, (await loaded(w.log)).actions.at(-1)!)).status, "completed");
    // One cut, of the last shot's own segment at its out-point in the board's clip, filed onto shot 15.
    assert.deepEqual(cut.map((call) => call.atSec), [19.5]);
    assert.ok(cut[0]!.input.endsWith(join("takes", pass!.id, "output-1.mp4")), cut[0]!.input);
    const world = w.store.getBundle(), after = world.productions.find((production) => production.meta.id === PRODUCTION)!;
    const still = world.artifacts.find((artifact) => artifact.id === after.selections["sh_15"]?.startFrameArtifactId);
    assert.deepEqual(still?.boundaryExtraction, { sourceTakeId: segments[2]!.id, mediaTakeId: pass!.id, atSec: 19.5, method: "ffmpeg-frame/1" });
    assert.equal(after.selections["sh_14"]?.acceptedTakeId, segments[2]!.id, "the accept itself is as it was");
  });

  it("accepts a board as its picture cuts it: cut there first, and its shots take the new segments, the old kept (issue 3410)", async () => {
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const measured: string[] = [], checked: string[] = [];
    const w = await setup(context, {
      passCuts: async (_productionId, pass) => { measured.push(pass.id); return { durationSec: 19.5, cuts: [6.9, 12.8] }; },
      checkTakes: (_productionId, takeIds) => { checked.push(...takeIds); },
    });
    const landing = `productions/${PRODUCTION}/incoming/sc_04-board`;
    await mkdir(join(w.store.dir, landing), { recursive: true });
    await writeFile(join(w.store.dir, landing, "output-1.mp4"), Buffer.from("fake-mp4-bytes-fake-mp4-bytes"));
    const job: Job = {
      id: "jb_01J8E0000000000000000000B2", idempotencyKey: "01J8E1000000000000000000B2", worldId: w.store.worldId, productionId: PRODUCTION,
      target: { kind: "scene-pass", id: "sc_04", coversShots: ["sh_12", "sh_13", "sh_14"] }, capability: "video", provider: "higgsfield", model: "wan-3.0",
      params: { prompt: "the board prompt", shotPlan: [{ shotId: "sh_12", number: 12, startSec: 0, endSec: 6 }, { shotId: "sh_13", number: 13, startSec: 6, endSec: 12 },
        { shotId: "sh_14", number: 14, startSec: 12, endSec: 19.5 }], provenance: { canonRevision: 42, sheets: {} } },
      estimatedMicroUsd: 400000, status: "succeeded", providerJobId: "hf_b2", attempt: 1, landing: { dir: landing },
      landedFiles: [`${landing}/output-1.mp4`], error: null, createdAt: AT, updatedAt: AT,
    };
    // Landed on a build that could not read its picture: every segment on the plan.
    const [pass, ...planned] = await recordTakesFromJob(w.store, job, null);
    const read = currentReceipt(w.store, "takes", PRODUCTION);
    const one = turn(w.conversationId, context, { receipts: [read], actions: [{ kind: "production-take-review", productionId: PRODUCTION,
      takeId: pass!.id, review: { decision: "accept", shotId: "sh_12" }, checkReceiptIds: [read.id] }] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    await appendTurn(w.log, one, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions.at(-1)!;
    assert.match(card.shown.consequence, /^Cuts this board where its picture cuts/);
    assert.deepEqual(measured, [], "nothing is read to put the card up");
    const decided = await decide(w.lifecycle, w.log, card);
    assert.equal(decided.status, "completed");
    assert.deepEqual(measured, [pass!.id]);
    const after = w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!;
    const chosen = ["sh_12", "sh_13", "sh_14"].map((shotId) => after.takes.find((take) => take.id === after.selections[shotId]?.acceptedTakeId)!);
    assert.deepEqual(chosen.map((take) => [take.segment!.inSec, take.segment!.outSec]), [[0, 6.9], [6.9, 12.8], [12.8, 19.5]]);
    assert.deepEqual(chosen.map((take) => (take.params["segmentCut"] as { replaces?: string }).replaces), planned.map((take) => take.id));
    for (const old of planned) assert.ok(after.takes.some((take) => take.id === old.id), "the segments it replaced are kept");
    assert.deepEqual(checked, chosen.map((take) => take.id), "the new segments are checked as a landed take is");
  });

  it("refuses to put up a board accept whose pass is missing a shot's segment (issue 3405)", async () => {
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const w = await setup(context);
    const production = w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
    const pass = { ...production.takes.find((take) => take.kind === "clip")!, id: newId("tk"), coversShots: ["sh_12", "sh_13"] } as Take;
    delete (pass as { segment?: unknown }).segment;
    await w.store.commit({ kind: "board-pass-test", source: "test", files: [
      { path: `productions/${PRODUCTION}/takes/${pass.id}/take.json`, action: "create", baseHash: null, content: JSON.stringify(pass) }] });
    const read = currentReceipt(w.store, "takes", PRODUCTION);
    const one = turn(w.conversationId, context, { receipts: [read], actions: [{ kind: "production-take-review", productionId: PRODUCTION,
      takeId: pass.id, review: { decision: "accept", shotId: "sh_12" }, checkReceiptIds: [read.id] }] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    await appendTurn(w.log, one, prepared);
    await assert.rejects(bindAll(w.lifecycle, prepared), /no segment for shot sh_12/);
  });

  it("shows rich take evidence, records cited rejection, and trims only the selected take", async () => {
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const w = await setup(context);
    const takeId = "tk_01J8C0000000000000000000C3";
    const selectedBefore = w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!
      .selections["sh_12"]?.acceptedTakeId;
    const reviewReceipt = currentReceipt(w.store, "takes", PRODUCTION);
    const reviewTurn = turn(w.conversationId, context, {
      receipts: [reviewReceipt],
      actions: [{
        kind: "production-take-review",
        productionId: PRODUCTION,
        takeId,
        review: {
          decision: "reject",
          shotId: "sh_12",
          citation: { sheet: "maren-kest", field: "appearance", note: "The coat drifted." },
        },
        checkReceiptIds: [reviewReceipt.id],
      }],
    });
    const reviewPrepared = prepareWorldChatActions(w.store, w.lifecycle, reviewTurn);
    await appendTurn(w.log, reviewTurn, reviewPrepared);
    await bindAll(w.lifecycle, reviewPrepared);
    const reviewCard = (await loaded(w.log)).actions[0]!;
    assert.equal(reviewCard.shown.body.family, "take-review");
    if (reviewCard.shown.body.family === "take-review") {
      assert.match(reviewCard.shown.body.mediaPath ?? "", /clip\.mp4$/);
      assert.equal(reviewCard.shown.body.currentSelection, selectedBefore);
      assert.equal(reviewCard.shown.body.rejectionCitation?.field, "appearance");
      assert.ok((reviewCard.shown.body.reviewHistory ?? []).length > 0);
    }
    assert.equal((await decide(w.lifecycle, w.log, reviewCard)).status, "completed");
    const afterReview = w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!;
    assert.equal(afterReview.reviews.at(-1)?.citation?.note, "The coat drifted.");
    assert.equal(afterReview.selections["sh_12"]?.acceptedTakeId, selectedBefore);

    const trimReceipt = currentReceipt(w.store, "takes", PRODUCTION);
    const trimTurn = turn(w.conversationId, context, {
      receipts: [trimReceipt],
      actions: [{
        kind: "production-take-trim",
        productionId: PRODUCTION,
        shotId: "sh_12",
        takeId: selectedBefore!,
        trimInSec: 0.5,
        checkReceiptIds: [trimReceipt.id],
      }],
    });
    const trimPrepared = prepareWorldChatActions(w.store, w.lifecycle, trimTurn);
    await appendTurn(w.log, trimTurn, trimPrepared);
    await bindAll(w.lifecycle, trimPrepared);
    const trimCard = (await loaded(w.log)).actions.at(-1)!;
    assert.equal((await decide(w.lifecycle, w.log, trimCard)).status, "completed");
    const selection = w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!
      .selections["sh_12"]!;
    assert.equal(selection.acceptedTakeId, selectedBefore);
    assert.equal(selection.trimInSec, 0.5);
  });

  it("keeps an approved Stage action awaiting the renderer, then files its correlated playblast", async () => {
    const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
    const w = await setup(context, {mediaProbe:{durationSec:async()=>4,info:async()=>({durationSec:4,hasAudio:false,width:16,height:9,frameRate:30})}});
    const production = w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
    const scene = production.scenes.find((candidate) => candidate.id === context.sceneId)!;
    const sceneFile = production.sceneFiles[scene.id]!;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
    const staging = stageShot(shot, { cast: ["maren-kest"], sets: ["The Vigil"], durationSec: 4 });
    await applySceneCommand(w.store, {
      productionId: PRODUCTION,
      sceneFile,
      sceneId: scene.id,
      baseVersion: scene.version,
      command: {
        kind: "edit-stage",
        shotId: shot.id,
        staging: {
          cast: staging.cast,
          sets: staging.sets,
          keys: staging.keys,
          rig: staging.rig,
          seed: staging.seed,
          rigIntensity: staging.rigIntensity,
        },
      },
    });
    const stagedProduction = w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
    const stagedScene = stagedProduction.scenes.find((candidate) => candidate.id === context.sceneId)!;
    const stagedShot = orderedShots(stagedScene).find((candidate) => candidate.id === "sh_12")!;
    const receipt = currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`);
    const oneTurn = turn(w.conversationId, context, {
      receipts: [receipt],
      actions: [{
        kind: "production-stage-playblast",
        productionId: PRODUCTION,
        sceneId: context.sceneId,
        shotId: stagedShot.id,
        checkReceiptIds: [receipt.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions[0]!;
    assert.equal(card.shown.productionPreview?.kind, "scene");
    assert.deepEqual(card.shown.productionPreview, { kind: "scene", before: stagedScene, after: stagedScene });
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "awaiting-host");

    const hostDir = join(w.store.dir, ".staging", "private-stage-spool");
    await mkdir(hostDir, { recursive: true });
    const sourcePath = join(hostDir, "private-playblast.mp4");
    const openingFrameSourcePath = join(hostDir, "private-opening-frame.png");
    await writeFile(sourcePath, new Uint8Array([
      0, 0, 0, 12, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
      0, 0, 0, 8, 0x6d, 0x6f, 0x6f, 0x76,
      0, 0, 0, 9, 0x6d, 0x64, 0x61, 0x74, 0,
    ]));
    await writeFile(openingFrameSourcePath, encodePng(solidImage(16, 9, [20, 40, 60, 255])));
    const payload = {
      kind: "conversation-action-stage-playblast-complete" as const,
      worldId: w.store.worldId,
      conversationId: w.conversationId,
      actionId: card.actionId,
      status: "completed" as const,
      productionId: PRODUCTION,
      sceneFile,
      sceneId: stagedScene.id,
      baseVersion: stagedScene.version,
      shotId: stagedShot.id,
      stagingVersion: stagedShot.staging!.version,
      durationSec: stagedShot.durationSec ?? 4,
      aspect: "16:9",
      sourcePath,
      openingFrameSourcePath,
      referenceFrames: stageReferenceFrames(stagedShot.staging!.keys, stagedShot.durationSec ?? 4).map(frame => ({ ...frame, sourcePath: openingFrameSourcePath })),
    };
    const adapter = w.adapters.find((candidate) => candidate.actionKind === card.actionKind)!;
    assert.equal((await adapter.completeHost!(card, payload)).status, "completed");
    assert.equal((await loaded(w.log)).actions[0]!.status, "awaiting-host", "the host outcome append was interrupted");

    const completed = await w.lifecycle.completeHostAction({
      conversationId: w.conversationId,
      actionId: card.actionId,
      payload,
    });

    assert.equal(completed, true);
    const settled = (await loaded(w.log)).actions[0]!;
    assert.equal(settled.status, "completed");
    assert.equal(settled.receipt?.kind, "stage-playblast");
    const filedProduction = w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
    const filedShot = orderedShots(filedProduction.scenes.find((candidate) => candidate.id === context.sceneId)!)
      .find((candidate) => candidate.id === stagedShot.id)!;
    assert.ok(filedShot.staging?.playblast);
    assert.equal(settled.receipt?.id, filedShot.staging!.playblast!.artifactId, "host replay retains the exact filed video");
    const reconciled = await adapter.reconcile!(card);
    assert.equal(reconciled?.receipt?.id, filedShot.staging!.playblast!.artifactId, "restart returns the same video receipt");
    const events = await readFile(join(w.store.dir, ".conversations", w.conversationId, "events.jsonl"), "utf8");
    assert.equal(events.includes("private-playblast.mp4"), false);
    assert.equal(events.includes("private-opening-frame.png"), false);
  });

  it("applies one semantic routing command only after approval", async () => {
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const w = await setup(context);
    const routing = currentReceipt(w.store, "routing", PRODUCTION);
    const scenes = currentReceipt(w.store, "scenes", PRODUCTION);
    const before = w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!.routing;
    const oneTurn = turn(w.conversationId, context, {
      receipts: [routing, scenes],
      actions: [{
        kind: "production-routing",
        productionId: PRODUCTION,
        command: { operation: "set-start", sceneId: "sc_04" },
        checkReceiptIds: [routing.id, scenes.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn, w.actionDeps);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);

    assert.deepEqual(
      w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!.routing,
      before,
    );
    const card = (await loaded(w.log)).actions.at(-1)!;
    assert.equal(card.authority.kind, "routing");
    assert.equal(card.shown.body.family, "command");
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    const after = w.store.getBundle().productions.find((production) => production.meta.id === PRODUCTION)!.routing!;
    assert.equal(after.start, "sc_04");
    assert.equal(after.version, (before?.version ?? 0) + 1);
  });

  it("shows complete local export effects and returns only a semantic receipt", async () => {
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const exportRecords: ArkeExportReadRecord[] = [];
    let starts = 0;
    const w = await setup(context, {
      getExports: () => exportRecords,
      startProductionExport: async (_action, card) => {
        starts += 1;
        return {
          status: "completed",
          receipt: { kind: "production-export", id: card.authority.id, summary: "The local production export completed." },
        };
      },
    });
    const timeline = currentReceipt(w.store, "timeline", PRODUCTION);
    const episodes = currentReceipt(w.store, "episodes", PRODUCTION);
    const exports = currentReceipt(w.store, "exports", PRODUCTION, exportRecords);
    const oneTurn = turn(w.conversationId, context, {
      receipts: [timeline, episodes, exports],
      actions: [{
        kind: "production-cut-export",
        productionId: PRODUCTION,
        scope: { kind: "production" },
        preset: "review-cut",
        checkReceiptIds: [timeline.id, episodes.id, exports.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn, w.actionDeps);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);

    const card = (await loaded(w.log)).actions.at(-1)!;
    const shown = JSON.stringify(card.shown);
    assert.equal(card.shown.body.family, "host-action");
    assert.equal(card.shown.productionPreview?.kind, "export");
    if (card.shown.productionPreview?.kind !== "export") assert.fail("Expected frozen export preview");
    assert.equal(card.shown.productionPreview.preset, "review-cut");
    assert.equal(card.shown.productionPreview.dimensions, "1280 × 720");
    assert.equal(card.shown.productionPreview.subtitles, "None");
    assert.equal(w.store.getBundle().meta.schemaVersion, 63);
    assert.match(shown, /Scope:/);
    assert.match(shown, /Preset:/);
    assert.match(shown, /Outputs:/);
    assert.match(shown, /Overwrite\/destructive effects:/);
    assert.match(shown, /Privacy\/network:/);
    assert.match(shown, /Cancellation:/);
    const exportAdapter = worldChatActionAdapters(w.store, w.gate, NOW, w.actionDeps)
      .find((adapter) => adapter.actionKind === "world-chat-production-cut-export")!;
    assert.equal(
      (await exportAdapter.reconcile?.({ ...card, status: "running" }))?.status,
      "failed",
      "a restart cannot leave a lost local encode running forever",
    );
    assert.equal(starts, 0);
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    assert.equal(starts, 1);
    const settled = (await loaded(w.log)).actions.at(-1)!;
    assert.equal(settled.receipt?.id, card.authority.id);
    assert.equal(JSON.stringify(settled).includes("C:\\private"), false);
    const service = new ConversationActionService(w.store, { gate: w.gate, now: NOW, isWorldOpen: () => true, actions: w.actionDeps });
    exportRecords.push({ id: card.authority.id, worldId: w.store.worldId, productionId: PRODUCTION, status: "done", percent: 100, output: "exports/review.mp4", error: null });
    assert.deepEqual((await service.project([settled]))[0]!.exportState, { status: "done", percent: 100, output: "exports/review.mp4" });
    exportRecords[0] = { ...exportRecords[0]!, output: "C:/private/review.mp4" };
    assert.equal((await service.project([settled]))[0]!.exportState?.output, null);
    exportRecords[0] = { ...exportRecords[0]!, worldId: ulid() };
    assert.equal((await service.project([settled]))[0]!.exportState, undefined);
  });

  it("asks for a copy that fits a size on its card, raises the world before holding one, and refuses one too long to fit (issue 3354)", async () => {
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const exportRecords: ArkeExportReadRecord[] = [];
    const w = await setup(context, {
      getExports: () => exportRecords,
      startProductionExport: async (_action, card) => ({ status: "completed", receipt: { kind: "production-export", id: card.authority.id, summary: "The local production export completed." } }),
    });
    const timeline = currentReceipt(w.store, "timeline", PRODUCTION);
    const episodes = currentReceipt(w.store, "episodes", PRODUCTION);
    const exports = currentReceipt(w.store, "exports", PRODUCTION, exportRecords);
    const oneTurn = turn(w.conversationId, context, {
      receipts: [timeline, episodes, exports],
      actions: [30, 1].map((fitsInMb) => ({
        kind: "production-cut-export" as const,
        productionId: PRODUCTION,
        scope: { kind: "production" as const },
        preset: "master" as const,
        fitsInMb,
        checkReceiptIds: [timeline.id, episodes.id, exports.id],
      })),
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn, w.actionDeps);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const [fits, tooSmall] = (await loaded(w.log)).actions;
    if (fits?.shown.productionPreview?.kind !== "export") assert.fail("Expected frozen export preview");
    assert.equal(fits.shown.productionPreview.fitsInMb, 30);
    assert.equal(fits.shown.productionPreview.dimensions, "1280 × 720", "a 1080p master's copy is 720p");
    assert.match(fits.shown.title, /as master to fit 30 MB$/);
    assert.ok(fits.shown.ripples.includes("Size: a copy that fits 30 MB, at most 720p, encoded in two passes."));
    assert.equal(fits.approvalBlockedReason, undefined);
    assert.equal(w.store.getBundle().meta.schemaVersion, SEND_COPY_SCHEMA_VERSION, "a build before the field would refuse the conversation");
    // The story's shots run over a minute; 1 MB of that would leave the picture under its floor.
    assert.match(tooSmall?.approvalBlockedReason ?? "", /^Too long for 1 MB · needs \d+ MB$/);
  });

  /*
   * One chapter on Arke's card (issue 3427). The saltlight cut, assembled, runs 1,608 frames at 24
   * fps; frames 720 to 1300 are 580 of them, 24 seconds, which a megabyte holds and the whole film's
   * 67 do not. The card names the frames and the length, raises the world before it holds a range,
   * and refuses a stretch the export would refuse, in the export's own words, before anything renders.
   */
  type CutExportScope = Extract<ModelWorldChatAction, { kind: "production-cut-export" }>["scope"];
  const chapterCard = (reads: readonly WorldChatCheckReceipt[], scope: CutExportScope, extra: { fitsInMb?: number } = {}) =>
    ({ kind: "production-cut-export" as const, productionId: PRODUCTION, scope, preset: "master" as const, ...extra, checkReceiptIds: reads.map((read) => read.id) });

  for (const changed of [false, true]) it(`identifies a draft before approving a local master with an animatic slate · changed ${changed} (#3828)`, async t => {
    const context = { kind: "production" as const, productionId: PRODUCTION };
    let starts = 0;
    const w = await setup(context, { getExports: () => [], startProductionExport: async (_action, card) => {
      starts++;
      return { status: "completed", receipt: { kind: "production-export", id: card.authority.id, summary: "Local draft." } };
    } });
    const timeline = await assembleStory(w.store, PRODUCTION);
    const read = w.store.getBundle.bind(w.store);
    const p = read().productions.find(item => item.meta.id === PRODUCTION)!;
    const approvals = p.scenes.map(page => ({ format: 1 as const, requestId: ulid(), productionId: p.meta.id,
      sceneId: page.id, revision: timeline.revision, sceneVersion: page.version, approvedAt: AT,
      digest: `sha256:${"a".repeat(64)}`, snapshot: "{}", media: [] }));
    // The lifecycle refreshes the world between preview and approval.
    const source = t.mock.method(w.store, "getBundle", () => {
      const bundle = read();
      return { ...bundle, productions: bundle.productions.map(item => item.meta.id === PRODUCTION ? { ...item, animaticApprovals: approvals } : item) };
    });
    const reads = [currentReceipt(w.store, "timeline", PRODUCTION), currentReceipt(w.store, "episodes", PRODUCTION), currentReceipt(w.store, "exports", PRODUCTION, [])];
    const request = turn(w.conversationId, context, { receipts: reads, actions: [chapterCard(reads, { kind: "production" })] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, request, w.actionDeps);
    await appendTurn(w.log, request, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions.at(-1)!;
    assert.match(card.shown.title, /draft.*master/);
    assert.match(card.shown.ripples.join(" "), /slate at Cut frame/);
    assert.equal(starts, 0);
    if (changed) source.mock.restore();
    assert.equal((await decide(w.lifecycle, w.log, card)).status, changed ? "stale" : "completed");
    assert.equal(starts, changed ? 0 : 1);
  });

  it("asks for one chapter on its card by its frames and length, sized from the chapter, and raises the world before holding it (issue 3427)", async () => {
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const exportRecords: ArkeExportReadRecord[] = [];
    const started: unknown[] = [];
    const w = await setup(context, {
      getExports: () => exportRecords,
      startProductionExport: async (action, card) => {
        started.push(action.scope);
        return { status: "completed", receipt: { kind: "production-export", id: card.authority.id, summary: "The local export of frames 720 to 1300 completed." } };
      },
    });
    await assembleStory(w.store, PRODUCTION);
    const reads = [currentReceipt(w.store, "timeline", PRODUCTION), currentReceipt(w.store, "episodes", PRODUCTION), currentReceipt(w.store, "exports", PRODUCTION, exportRecords)];
    const oneTurn = turn(w.conversationId, context, { receipts: reads, actions: [
      chapterCard(reads, { kind: "range", startFrame: 720, endFrame: 1300 }, { fitsInMb: 1 }),
      chapterCard(reads, { kind: "production" }, { fitsInMb: 1 }),
    ] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn, w.actionDeps);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const [chapter, whole] = (await loaded(w.log)).actions;
    assert.ok(chapter && whole);
    assert.equal(chapter.shown.title, "Export frames 720 to 1300 (0:24) as master to fit 1 MB");
    assert.ok(chapter.shown.ripples.includes("Scope: frames 720 to 1300 (0:24)."), JSON.stringify(chapter.shown.ripples));
    if (chapter.shown.productionPreview?.kind !== "export") assert.fail("Expected frozen export preview");
    assert.equal(chapter.shown.productionPreview.scope, "Frames 720 to 1300");
    assert.equal(Math.round(chapter.shown.productionPreview.durationSec! * 24), 580, "the chapter's own length, not the film's");
    assert.equal(chapter.approvalBlockedReason, undefined, "a megabyte holds the chapter's 24 seconds");
    assert.match(whole.approvalBlockedReason ?? "", /^Too long for 1 MB · needs \d+ MB$/, "and not the film's 67");
    assert.equal(w.store.getBundle().meta.schemaVersion, CUT_RANGE_SCHEMA_VERSION, "a build before the range would refuse the conversation");
    assert.equal((await decide(w.lifecycle, w.log, chapter)).status, "completed");
    assert.deepEqual(started, [{ kind: "range", startFrame: 720, endFrame: 1300 }], "the approved card starts exactly that stretch");
  });

  it("refuses a chapter the export would refuse when its card is prepared, in the export's words (issue 3427)", async () => {
    const context = { kind: "production" as const, productionId: PRODUCTION };
    let starts = 0;
    const w = await setup(context, { getExports: () => [], startProductionExport: async () => { starts += 1; return { status: "failed", detail: "Not reached." }; } });
    const prepare = async (scopes: CutExportScope[]) => {
      const reads = [currentReceipt(w.store, "timeline", PRODUCTION), currentReceipt(w.store, "episodes", PRODUCTION), currentReceipt(w.store, "exports", PRODUCTION)];
      const oneTurn = turn(w.conversationId, context, { receipts: reads, actions: scopes.map((scope) => chapterCard(reads, scope)) });
      const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn, w.actionDeps);
      await appendTurn(w.log, oneTurn, prepared);
      await bindAll(w.lifecycle, prepared);
      return (await loaded(w.log)).actions.slice(-scopes.length);
    };
    const [unsaved] = await prepare([{ kind: "range", startFrame: 0, endFrame: 24 }]);
    assert.equal(unsaved?.approvalBlockedReason, CUT_RANGE_NEEDS_TIMELINE);
    await assembleStory(w.store, PRODUCTION);
    const refused = await prepare([{ kind: "range", startFrame: 720, endFrame: 720 }, { kind: "range", startFrame: 1300, endFrame: 720 }, { kind: "range", startFrame: 720, endFrame: 1609 }]);
    assert.deepEqual(refused.map((card) => card.approvalBlockedReason), [
      "The stretch is empty: it starts and ends at frame 720",
      "The stretch ends at frame 720, before it starts at frame 1300",
      "The stretch runs to frame 1609, past the end of the cut at frame 1608",
    ]);
    assert.ok(refused.every((card) => card.shown.body.family === "host-action" && card.shown.body.effect === card.approvalBlockedReason), "the card says why");
    assert.equal(starts, 0, "nothing renders");
  });

  it("asks nothing new of the world for a card for the whole cut (issue 3427)", async () => {
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const w = await setup(context, { getExports: () => [], startProductionExport: async (_action, card) => ({ status: "completed", receipt: { kind: "production-export", id: card.authority.id, summary: "Done." } }) });
    await assembleStory(w.store, PRODUCTION);
    const before = w.store.getBundle().meta.schemaVersion;
    const reads = [currentReceipt(w.store, "timeline", PRODUCTION), currentReceipt(w.store, "episodes", PRODUCTION), currentReceipt(w.store, "exports", PRODUCTION)];
    const oneTurn = turn(w.conversationId, context, { receipts: reads, actions: [chapterCard(reads, { kind: "production" })] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn, w.actionDeps);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const [card] = (await loaded(w.log)).actions;
    assert.equal(card?.shown.title, "Export complete production as master");
    assert.ok(w.store.getBundle().meta.schemaVersion < CUT_RANGE_SCHEMA_VERSION, `the world stays below ${CUT_RANGE_SCHEMA_VERSION}`);
    assert.ok(w.store.getBundle().meta.schemaVersion <= Math.max(before, PRODUCTION_TIMELINE_CARD_SCHEMA_VERSION), "raised no further than any export card's preview takes it");
  });

  it("keeps partial multi-card delivery outcomes independent without claiming rollback", async () => {
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const exportRecords: ArkeExportReadRecord[] = [];
    const w = await setup(context, {
      getExports: () => exportRecords,
      startProductionExport: async (action, card) => action.preset === "review-cut"
        ? {
            status: "completed",
            receipt: { kind: "production-export", id: card.authority.id, summary: "The review cut completed." },
          }
        : { status: "failed", detail: "The master export failed." },
    });
    const timeline = currentReceipt(w.store, "timeline", PRODUCTION);
    const episodes = currentReceipt(w.store, "episodes", PRODUCTION);
    const exports = currentReceipt(w.store, "exports", PRODUCTION, exportRecords);
    const oneTurn = turn(w.conversationId, context, {
      receipts: [timeline, episodes, exports],
      actions: (["review-cut", "master"] as const).map((preset) => ({
        kind: "production-cut-export" as const,
        productionId: PRODUCTION,
        scope: { kind: "production" as const },
        preset,
        checkReceiptIds: [timeline.id, episodes.id, exports.id],
      })),
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn, w.actionDeps);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const cards = (await loaded(w.log)).actions;

    assert.equal((await decide(w.lifecycle, w.log, cards[0]!)).status, "completed");
    assert.equal((await decide(w.lifecycle, w.log, cards[1]!)).status, "failed");
    const settled = (await loaded(w.log)).actions;
    assert.deepEqual(settled.map((card) => card.status), ["completed", "failed"]);
    assert.equal(settled[0]!.receipt?.kind, "production-export");
    assert.equal(settled[1]!.statusDetail, "The master export failed.");
  });

  it("cancels only a running export selected from the complete export read", async () => {
    const context = { kind: "production" as const, productionId: PRODUCTION };
    const exportId = `ex_${ulid()}`;
    const exportRecords: ArkeExportReadRecord[] = [{
      id: exportId,
      worldId: "placeholder",
      productionId: PRODUCTION,
      status: "running",
      percent: 40,
      output: null,
      error: null,
    }];
    let cancelled = "";
    const w = await setup(context, {
      getExports: () => exportRecords,
      cancelExport: (id) => {
        cancelled = id;
        return true;
      },
    });
    exportRecords[0] = { ...exportRecords[0]!, worldId: w.store.worldId };
    const exports = currentReceipt(w.store, "exports", PRODUCTION, exportRecords);
    const oneTurn = turn(w.conversationId, context, {
      receipts: [exports],
      actions: [{
        kind: "production-export-cancel",
        productionId: PRODUCTION,
        exportId,
        checkReceiptIds: [exports.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn, w.actionDeps);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions.at(-1)!;
    assert.equal(cancelled, "");
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    assert.equal(cancelled, exportId);
  });

  it("rejects host destinations in model-authored export actions", () => {
    assert.throws(() => ModelWorldChatActionSchema.parse({
      kind: "production-cut-export",
      productionId: PRODUCTION,
      scope: { kind: "production" },
      preset: "master",
      destinationPath: "C:\\private\\delivery.mp4",
      checkReceiptIds: [newId("check")],
    }));
  });

  it("binds a durable Bench quote before dispatch", async () => {
    let dispatched = 0;
    const w = await setup({ kind: "world" }, {
      getGenerationRouteRows: () => [],
      getJobs: () => [],
      quoteBenchGeneration: async () => ({
        authorityRevision: 7,
        body: {
          family: "generation",
          medium: "image",
          purpose: "Bench exploration",
          prompt: "Salt-stained ledger studies",
          exclusions: ["No lettering"],
          references: [],
          provider: "fal",
          model: "flux",
          options: [{ label: "aspect", value: "16:9" }],
          quantity: 2,
          output: "Immutable Bench takes",
          dimensions: "16:9",
          privacy: ["The brief is sent to the provider."],
          cost: "$0.0200 estimated; actual cost may differ",
          quoteDigest: `sha256:${"b".repeat(64)}`,
          quoteExpiresAt: "2026-09-04T12:15:00.000Z",
          estimatedMicroUsd: 20_000,
          currency: "USD",
          estimateMayVary: true,
          deterministicInputs: ["Bench revision 7"],
          cancellationSupported: true,
        },
      }),
      dispatchBenchGeneration: async () => {
        dispatched += 1;
        return { status: "queued", detail: "2 Bench items reserved and queued." };
      },
    });
    const sessionId = `sess_${"0".repeat(26)}`;
    await new BenchStore(sessionDir(w.store.dir, sessionId)).create(sessionId, AT);
    const receipt = currentReceipt(w.store, "jobs");
    const routeReceipt = currentReceipt(w.store, "generation-routes");
    const benchReceipt = currentReceipt(w.store, "bench", sessionId);
    const oneTurn = turn(w.conversationId, { kind: "world" }, {
      receipts: [receipt, routeReceipt, benchReceipt],
      actions: [{
        kind: "bench-generation",
        sessionId: `sess_${"0".repeat(26)}`,
        composer: {
          mode: "image",
          provider: "fal",
          model: "flux",
          params: { kind: "image", aspect: "16:9", count: 2 },
          brief: "Salt-stained ledger studies",
        },
        checkReceiptIds: [receipt.id, routeReceipt.id, benchReceipt.id],
      }],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn, w.actionDeps);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions.at(-1)!;
    assert.equal(dispatched, 0);
    assert.equal(card.shown.body.family, "generation");
    if (card.shown.body.family !== "generation") return;
    assert.equal(card.shown.body.quoteDigest, `sha256:${"b".repeat(64)}`);
    assert.equal(card.shown.body.estimateMayVary, true);
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "queued");
    assert.equal(dispatched, 1);
  });
});

/**
 * A passage revision is held to the passage that was selected (turn 128, codex round three): the
 * selection travels on the turn as a structured subject, and an action that comes back aimed
 * elsewhere is refused before anything is staged.
 */
describe("a passage revision is held to the selected passage (turn 128)", () => {
  const context = { kind: "production" as const, productionId: "the-ledger-of-nights" };
  const subject = { kind: "passage" as const, chapterId: "neap", paragraph: 2, text: "Maren has the 1820 volume open on the rail desk" };
  const revision = (chapterId: string, find: string, paragraph?: number) => ({
    kind: "production-chapter" as const,
    productionId: "the-ledger-of-nights",
    change: { operation: "edit" as const, chapterId, changes: { passage: { find, with: "x", ...(paragraph === undefined ? {} : { paragraph }) } } },
    checkReceiptIds: [],
  });

  it("refuses another chapter, another paragraph, and words outside the selection, by name", async () => {
    const w = await setup(context);
    const held = (action: ReturnType<typeof revision>) =>
      prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, context, { actions: [action], subject }));
    assert.throws(() => held(revision("the-same-ink", "the 1820 volume")), /This ask was about a passage in chapter neap; the revision names the-same-ink/);
    assert.throws(() => held(revision("neap", "the 1820 volume", 3)), /This ask was about paragraph 2 of chapter neap; the revision names paragraph 3/);
    assert.throws(() => held(revision("neap", "the rail desk under her coat", 2)), /not within the words this ask was about/);
    // Within the selection, with whitespace folded, the subject holds; the missing read receipt
    // is the next refusal, which is the proof the passage check came first.
    assert.throws(() => held(revision("neap", "the  1820\nvolume", 2)), (err: unknown) => !/This ask was about|not within the words/.test(String(err)));
  });

  it("holds nothing when nothing was selected, or when the action is not a passage", async () => {
    const w = await setup(context);
    const bare = turn(w.conversationId, context, { actions: [revision("the-same-ink", "anything")] });
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, bare), (err: unknown) => !/This ask was about|not within the words/.test(String(err)), "only the read is missing");
    const whole = turn(w.conversationId, context, {
      actions: [{ kind: "production-chapter", productionId: "the-ledger-of-nights", change: { operation: "edit", chapterId: "the-same-ink", changes: { body: "Whole." } }, checkReceiptIds: [] }],
      subject,
    });
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, whole), (err: unknown) => !/This ask was about|not within the words/.test(String(err)), "a body is not held to a passage");
  });

  it("a reply-only ask stages nothing, whatever the model returned (codex, round four)", async () => {
    const w = await setup(context);
    const asked = turn(w.conversationId, context, { actions: [revision("neap", "the 1820 volume", 2)], subject, replyOnly: true });
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, asked), /This ask was for a reply only; nothing is staged from it/);
    const quiet = turn(w.conversationId, context, { actions: [], replyOnly: true });
    assert.deepEqual(prepareWorldChatActions(w.store, w.lifecycle, quiet), [], "a reply with no action is the promise kept");
    // Every channel, not only actions (codex, round five): a bible edit, a scene edit, an editor
    // request or a candidate on a reply-only turn is refused the same way.
    const edited = turn(w.conversationId, context, { bibleEdits: [{ op: "append", text: "The bells answer a called tide." } as never], replyOnly: true });
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, edited), /This ask was for a reply only/);
    const grouped = turn(w.conversationId, context, { groups: [{ id: "grp_1", status: "live", members: [] } as never], replyOnly: true });
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, grouped), /This ask was for a reply only/, "a group change is a change too");
  });

  it("the guard folds emphasis as the matcher does: a quote of the file's __not__ is within a selection served as **not** (codex on PR 903, round four)", async () => {
    const w = await setup(context);
    const held = (find: string, text: string) =>
      prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, context, { actions: [revision("neap", find, 2)], subject: { ...subject, text } }));
    // Within, once the markers fold: the next refusal is the missing read receipt, which is the
    // proof the guard let it through.
    assert.throws(() => held("__not__ wrong", "She was **not** wrong."), (err: unknown) => !/This ask was about|not within the words/.test(String(err)));
    assert.throws(() => held("not right", "She was **not** wrong."), /not within the words this ask was about/);
  });

  it("the paragraph the ask named must come back, and either spelling of the chapter is the chapter (codex, round five)", async () => {
    const w = await setup(context);
    const held = (action: ReturnType<typeof revision>) =>
      prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, context, { actions: [action], subject }));
    assert.throws(() => held(revision("neap", "the 1820 volume")), /the revision must name that paragraph/, "an action without the paragraph would search the whole chapter");
    // The file stem names the same chapter as its id; the guard resolves both before comparing.
    assert.throws(() => held(revision("01-neap", "the 1820 volume", 2)), (err: unknown) => !/This ask was about|not within the words/.test(String(err)), "the stem is the chapter, so only the read is missing");
  });
});


describe("authored chapter inventory freshness (#2065)", () => {
  const context = { kind: "production" as const, productionId: "the-ledger-of-nights" };
  async function chapterEdit(full = false) {
    const w = await setup(context);
    const leases = new QueryLeaseRegistry(() => w.store.worldId);
    const lease = leases.mint({ worldId: w.store.worldId, conversationId: w.conversationId, runId: newId("run"), allowedAttachmentIds: [] });
    const retrieval = new WorldChatRetrieval({ leases, getBundle: () => w.store.getBundle(), getIndex: () => null,
      attachments: new WorldChatAttachmentStore(w.store.dir), findAttachment: async () => null,
      getChapterBody: async (productionId, file) => (await openChapter(w.store, productionId, file)).body });
    const read = async (tool: string, args: Record<string, unknown>) => {
      let outcome = await retrieval.call(lease.token, tool, args);
      while (outcome.receipt.nextCursor) outcome = await retrieval.call(lease.token, tool, { ...args, cursor: outcome.receipt.nextCursor });
      return outcome.receipt;
    };
    const chapters = await read("list_chapters", { productionId: context.productionId, ...(full ? {} : { section: "plan" }) });
    const story = await read("get_story", { productionId: context.productionId, section: "overview" });
    const target = await read("get_chapter", { productionId: context.productionId, chapterId: "neap" });
    const receipts = [chapters, story, target];
    const action = { kind: "production-chapter" as const, productionId: context.productionId,
      change: { operation: "edit" as const, chapterId: "neap", changes: { status: "reviewed" } }, checkReceiptIds: receipts.map(r => r.id) };
    const one = turn(w.conversationId, context, { receipts, actions: [action] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    await appendTurn(w.log, one, prepared); await bindAll(w.lifecycle, prepared);
    const production = () => w.store.getBundle().productions.find(p => p.meta.id === context.productionId)!;
    return { ...w, read, one, action, chapters, production, card: (await loaded(w.log)).actions[0]! };
  }

  for (const full of [false, true]) it(`${full ? "refuses full reads" : "accepts explicit authoring reads"} after another chapter receives narration`, async () => {
    const w = await chapterEdit(full);
    const target = w.production().chapters.find(c => c.id === "neap")!;
    const before = await openChapter(w.store, context.productionId, target.file);
    const other = w.production().chapters.find(c => c.id !== target.id)!;
    other.audiobook = { chapterVersion: other.version, hash: other.bodyHash!, updatedAt: AT, takes: 2, flagged: 1 };
    other.voices = { unreadable: true };
    other.continuity = { unreadable: true };
    assert.equal((await decide(w.lifecycle, w.log, w.card)).status, full ? "pending" : "completed");
    const after = await openChapter(w.store, context.productionId, target.file);
    assert.equal(after.body, before.body, "a status-only edit preserves every manuscript character");
    assert.equal(w.production().chapters.find(c => c.id === target.id)!.status, full ? target.status : "reviewed");
  });

  for (const change of ["prose", "title", "plan", "order", "membership", "retirement", "target-audio"] as const) {
    it(`refuses changed ${change} after preparing an authoring read`, async () => {
      const w = await chapterEdit();
      const chapters = w.production().chapters, target = chapters.find(c => c.id === "neap")!;
      if (change === "prose") target.hash = "new-file-hash";
      if (change === "title") target.title += " changed";
      if (change === "plan") chapters[1]!.synopsis = "A revised neighbouring plan.";
      if (change === "order") chapters[1]!.order += 10;
      if (change === "membership") chapters.pop();
      if (change === "retirement") chapters[1]!.retired = true;
      if (change === "target-audio") target.audiobook = { chapterVersion: target.version, hash: target.bodyHash!, updatedAt: AT, takes: 1, flagged: 0 };
      const result = await decide(w.lifecycle, w.log, w.card);
      const targetChanged = ["prose", "title", "target-audio"].includes(change);
      assert.equal(result.status, targetChanged ? "stale" : "pending",
        "target changes stale the card; changed context requires an explicit saved-proposal review");
      assert.equal(result.disposition, "refused", "changed context never authorizes chat approval");
    });
  }

  it("rejects partial, foreign and inappropriate scoped reads, retaining passage requirements", async () => {
    const w = await chapterEdit();
    const prepare = (action: unknown, receipts: WorldChatCheckReceipt[]) => prepareWorldChatActions(w.store, w.lifecycle,
      turn(w.conversationId, context, { receipts, actions: [ModelWorldChatActionSchema.parse(action)] }));
    const story = w.one.receipts![1]!;
    const readAction = (chapterRead: WorldChatCheckReceipt) => ({ ...w.action, checkReceiptIds: [chapterRead.id, story.id] });
    const partial = { ...w.chapters, complete: false };
    assert.throws(() => prepare(readAction(partial), [partial, story]), /is an earlier page/);
    const foreign = await w.read("list_chapters", { productionId: "saltlight", section: "plan" });
    assert.throws(() => prepare(readAction(foreign), [foreign, story]), /requires the complete current chapters read for the-ledger-of-nights/);
    assert.throws(() => prepare({ kind: "chapter-review", productionId: context.productionId, chapterId: "neap",
      checkReceiptIds: [w.chapters.id] }, [w.chapters]), /chapter-plan inventory covers chapter authoring and ordering only/);
    assert.throws(() => prepare({ ...readAction(w.chapters), change: { operation: "edit", chapterId: "neap",
      changes: { passage: { find: "the ledger", with: "the book" } } } }, [w.chapters, story]), /requires the complete current chapters read for the-ledger-of-nights:neap/);
  });
});

it("verifies a fresh optional Bible receipt when preparing and approving a chapter order (#1925)", async () => {
  const context = { kind: "production" as const, productionId: "the-ledger-of-nights" };
  const w = await setup(context);
  const leases = new QueryLeaseRegistry(() => w.store.worldId);
  const lease = leases.mint({ worldId: w.store.worldId, conversationId: w.conversationId, runId: newId("run"), allowedAttachmentIds: [] });
  const retrieval = new WorldChatRetrieval({ leases, getBundle: () => w.store.getBundle(), getIndex: () => null,
    attachments: new WorldChatAttachmentStore(w.store.dir), findAttachment: async () => null });
  const bible = (await retrieval.call(lease.token, "get_bible", {})).receipt;
  assert.equal(bible.complete, true);
  assert.equal(bible.observedRevisionOrDigest, bibleFence(w.store.getBundle()));
  const chapters = currentReceipt(w.store, "chapters", context.productionId);
  const production = w.store.getBundle().productions.find(p => p.meta.id === context.productionId)!;
  const orderedIds = [...production.chapters].sort((a, b) => b.order - a.order).map(chapter => chapter.id);
  const one = turn(w.conversationId, context, { receipts: [chapters, bible], actions: [{
    kind: "production-chapter-order", productionId: context.productionId, orderedIds, checkReceiptIds: [chapters.id, bible.id],
  }] });
  const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
  await appendTurn(w.log, one, prepared);await bindAll(w.lifecycle, prepared);
  const card = (await loaded(w.log)).actions[0]!;
  assert.equal(card.shown.consequence, "Reorders the chapters shown below.");
  assert.equal(card.shown.body.family, "command");
  if (card.shown.body.family === "command") {
    assert.deepEqual(card.shown.body.commands.map(command => command.label), orderedIds.map((id, index) =>
      `${index + 1}. ${production.chapters.find(chapter => chapter.id === id)!.title}`), "#2013: show titles in the proposed order");
  }
  assert.deepEqual(card.shown.affectedTargets.map(target => target.id), orderedIds, "#2013: labels do not replace stable identities");
  assert.deepEqual(card.shown.affectedTargets.map(target => target.label), orderedIds.map(id => production.chapters.find(chapter => chapter.id === id)!.title));
  assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
  assert.deepEqual([...w.store.getBundle().productions.find(p => p.meta.id === context.productionId)!.chapters].sort((a,b)=>a.order-b.order).map(c=>c.id), orderedIds);
  assert.equal(bibleFence(w.store.getBundle()), bible.observedRevisionOrDigest, "ordering leaves the Bible unchanged");
});

it("binds order cards for maximum-length and legacy chapter titles (#2013)", async () => {
  for (const length of [200, 5_000]) {
    const context = { kind: "production" as const, productionId: "the-ledger-of-nights" };
    const w = await setup(context);
    const production = w.store.getBundle().productions.find(p => p.meta.id === context.productionId)!;
    production.chapters[0]!.title = "A".repeat(length);
    const chapters = currentReceipt(w.store, "chapters", context.productionId);
    const orderedIds = [...production.chapters].sort((a, b) => b.order - a.order).map(chapter => chapter.id);
    const one = turn(w.conversationId, context, { receipts: [chapters], actions: [{
      kind: "production-chapter-order", productionId: context.productionId, orderedIds, checkReceiptIds: [chapters.id],
    }] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    await appendTurn(w.log, one, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions[0]!;
    assert.deepEqual(card.shown.affectedTargets.map(target => target.id), orderedIds);
    assert.ok(card.shown.affectedTargets.every(target => target.label!.length <= 200));
    assert.equal(card.shown.body.family, "command");
    if (card.shown.body.family === "command") {
      const label = card.shown.body.commands.at(-1)!.label;
      assert.equal(label.length, 200);
      assert.match(label, /^4\. A+…$/);
    }
  }
});

it("ignores uncited stale context but diagnoses a cited stale Bible receipt (#1925)", async () => {
  const context = { kind: "production" as const, productionId: "the-ledger-of-nights" };
  const w = await setup(context);
  const bible = currentReceipt(w.store, "bible"), chapters = currentReceipt(w.store, "chapters", context.productionId);
  await applyTurnBibleEdits(w.store, [{ op: "set-section", heading: "Concurrent", text: "Moved." }], {
    source: "test", baseVersion: (await readBible(w.store.dir)).version,
  });
  const orderedIds = [...w.store.getBundle().productions.find(p => p.meta.id === context.productionId)!.chapters]
    .sort((a, b) => b.order - a.order).map(chapter => chapter.id);
  const action = { kind: "production-chapter-order" as const, productionId: context.productionId, orderedIds, checkReceiptIds: [chapters.id] };
  const one = turn(w.conversationId, context, { receipts: [chapters, bible], actions: [action] });
  assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, {
    ...one, actions: [{ ...action, checkReceiptIds: [chapters.id, bible.id] }],
  }), error => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /bible read is no longer current/);
    assert.ok(error.message.includes(`receipt ${bible.id}, target bible`));
    return true;
  });
  const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
  assert.deepEqual(prepared[0]!.intent.baseObservations.map(read => read.requirement), ["chapters"]);
  await appendTurn(w.log, one, prepared);
  await bindAll(w.lifecycle, prepared);
  assert.equal((await decide(w.lifecycle, w.log, (await loaded(w.log)).actions[0]!)).status, "completed");
});

it("refuses chapter ordering when a cited Bible changes after preparation (#1925)", async () => {
  const context = { kind: "production" as const, productionId: "the-ledger-of-nights" };
  const w = await setup(context);
  const receipts = [currentReceipt(w.store, "chapters", context.productionId), currentReceipt(w.store, "bible")];
  const before = [...w.store.getBundle().productions.find(p => p.meta.id === context.productionId)!.chapters]
    .sort((a, b) => a.order - b.order).map(chapter => chapter.id);
  const one = turn(w.conversationId, context, { receipts, actions: [{
    kind: "production-chapter-order", productionId: context.productionId, orderedIds: [...before].reverse(), checkReceiptIds: receipts.map(r => r.id),
  }] });
  const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
  await appendTurn(w.log, one, prepared);
  await bindAll(w.lifecycle, prepared);
  await applyTurnBibleEdits(w.store, [{ op: "set-section", heading: "Concurrent", text: "Moved." }], {
    source: "test", baseVersion: (await readBible(w.store.dir)).version,
  });
  assert.equal((await decide(w.lifecycle, w.log, (await loaded(w.log)).actions[0]!)).status, "stale");
  assert.deepEqual([...w.store.getBundle().productions.find(p => p.meta.id === context.productionId)!.chapters]
    .sort((a, b) => a.order - b.order).map(chapter => chapter.id), before);
});

it("still requires complete current chapter-list reads for the right production (#1925)", async () => {
  const context = { kind: "production" as const, productionId: "the-ledger-of-nights" };
  const w = await setup(context);
  const chapters = currentReceipt(w.store, "chapters", context.productionId);
  const orderedIds = w.store.getBundle().productions.find(p => p.meta.id === context.productionId)!.chapters.map(chapter => chapter.id);
  const refused = (receipts: WorldChatCheckReceipt[]) => prepareWorldChatActions(w.store, w.lifecycle,
    turn(w.conversationId, context, { receipts, actions: [{ kind: "production-chapter-order", productionId: context.productionId,
      orderedIds, checkReceiptIds: receipts.map(r => r.id) }] }));
  assert.throws(() => refused([]), /requires a complete current chapters read/);
  assert.throws(() => refused([{ ...chapters, complete: false }]), /is an earlier page/);
  assert.throws(() => refused([{ ...chapters, observedRevisionOrDigest: "stale" }]), /chapters read is no longer current/);
  assert.throws(() => refused([currentReceipt(w.store, "chapters", "saltlight")]), /requires the complete current chapters read for the-ledger-of-nights/);
});

it("stages a chapter with only the brief's eligible receipts and keeps section reads scoped", async () => {
  const context = { kind: "production" as const, productionId: "the-ledger-of-nights" };
  const w = await setup(context);
  const bundle = w.store.getBundle();
  const production = bundle.productions.find((p) => p.meta.id === context.productionId)!;
  const chapter = production.chapters[0]!;
  const openBefore = (await w.gate.listOpen()).length;
  const leases = new QueryLeaseRegistry(() => w.store.worldId);
  const lease = leases.mint({ worldId: w.store.worldId, conversationId: w.conversationId, runId: newId("run"), allowedAttachmentIds: [] });
  const retrieval = new WorldChatRetrieval({
    leases, getBundle: () => w.store.getBundle(), getIndex: () => null,
    attachments: new WorldChatAttachmentStore(w.store.dir), findAttachment: async () => null,
  });
  const receipts: WorldChatCheckReceipt[] = [];
  const read = async (tool: string, args: Record<string, unknown>) => {
    const outcome = await retrieval.call(lease.token, tool, args);
    receipts.push(outcome.receipt);
    return outcome;
  };
  const brief = await chapterDraftingBrief(bundle, context.productionId, chapter.id, read, 60_000);
  const eligible = [...brief.matchAll(/"proposalCheckReceiptId":"([^"]+)"/g)].map((match) => match[1]!);
  assert.equal(eligible.length, 2, "plan and overview are complete target reads");
  const draws = receipts.filter((r) => r.tool !== "target-read");
  assert.equal(draws.length, 4);
  assert.ok(draws.every((r) => !eligible.includes(r.id) && brief.includes(r.id)), "draw provenance is retained, but not offered as proposal receipts");
  const chapters = await read("list_chapters", { productionId: context.productionId });
  const action = {
    kind: "production-chapter" as const, productionId: context.productionId,
    change: { operation: "edit" as const, chapterId: chapter.id, changes: { body: "The bell stopped." } },
    checkReceiptIds: [...eligible, chapters.receipt.id],
  };
  const oneTurn = turn(w.conversationId, context, { receipts, actions: [action] });
  const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
  await appendTurn(w.log, oneTurn, prepared);
  await bindAll(w.lifecycle, prepared);
  assert.equal((await w.gate.listOpen()).length, openBefore + 1);
  assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, {
    ...oneTurn, actions: [{ ...action, checkReceiptIds: [...action.checkReceiptIds, draws[0]!.id] }],
  }), new RegExp(`final receipt from a complete target read: ${draws[0]!.id} is a search or draw.*This change needs list_chapters, get_chapter`), "the refusal names the receipt the retry must drop, and the reads that would do");
  // A look is evidence of looking, not a read (design turn 286): cited beside the reads, it is
  // left out rather than refusing the change; cited alone, the reads it lacks are still required.
  const look = await read("read_skill", { id: "continuity-across-cuts" });
  assert.doesNotThrow(() => prepareWorldChatActions(w.store, w.lifecycle, {
    ...oneTurn, actions: [{ ...action, checkReceiptIds: [...action.checkReceiptIds, look.receipt.id] }],
  }));
  assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, {
    ...oneTurn, actions: [{ ...action, checkReceiptIds: [look.receipt.id] }],
  }));
  assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, {
    ...oneTurn, actions: [{ kind: "production-overview", productionId: context.productionId, changes: { logline: "Changed" }, checkReceiptIds: eligible }],
  }), /requires the complete current story read/);
  const overview = receipts.find((r) => r.target?.id.endsWith(":overview"))!;
  const current = w.store.getBundle().productions.find((p) => p.meta.id === context.productionId)!;
  current.treatment += "A later treatment edit.";
  assert.equal((await read("get_story", { productionId: context.productionId, section: "overview" })).receipt.observedRevisionOrDigest, overview.observedRevisionOrDigest);
  current.proseStyle = { version: 1, voice: "A changed style." };
  assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, oneTurn), /story read is no longer current/);
});


it("accepts a legacy pending chapter draft without discarding it on upgrade (#1748)", async () => {
  const context = { kind: "production" as const, productionId: "the-ledger-of-nights" };
  const w = await setup(context), body = "An older draft still belongs to its author.";
  const receipts = [currentReceipt(w.store, "chapters", context.productionId), currentReceipt(w.store, "story", context.productionId)];
  const one = turn(w.conversationId, context, { receipts, actions: [{ kind: "production-chapter", productionId: context.productionId,
    change: { operation: "edit", chapterId: "neap", changes: { body } }, checkReceiptIds: receipts.map(receipt => receipt.id) }] });
  const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
  await appendTurn(w.log, one, prepared);
  const { intent, payload } = prepared[0]!;
  const authority = await w.adapters.find(adapter => adapter.actionKind === intent.actionKind)!.prepare!({ intent, payload });
  const shown = structuredClone(authority.shown);
  assert.equal(shown.body.family, "authored-diff");
  if (shown.body.family !== "authored-diff") throw new Error("Wrong review");
  shown.body.fields = shown.body.fields.filter(field => !field.label.startsWith(CHAPTER_WORD_COUNT_LABEL));
  const binding = ConversationActionBindingSchema.parse({ ...intent, authority: authority.authority, authorityRevision: authority.authorityRevision,
    previewDigest: conversationActionDigest(shown), shown, status: "pending", preparedAt: AT });
  await w.log.append({ type: "action.prepared", binding }, { at: AT });
  const old = (await loaded(new WorldChatStore(w.log.dir))).actions[0]!;
  assert.deepEqual(measuredChapterWords(old), []);
  assert.equal((await decide(w.lifecycle, w.log, old)).status, "completed");
  assert.equal((await openChapter(w.store, context.productionId, "neap")).body.trim(), body);
});

it("measures complete chapter proposals before clipping, retaining counts after decisions and reload (#1743, #1748)", async () => {
  const context = { kind: "production" as const, productionId: "the-ledger-of-nights" };
  const w = await setup(context);
  const before = await openChapter(w.store, context.productionId, "neap");
  const otherBefore = await openChapter(w.store, context.productionId, "the-same-ink");
  const body = "The river lay still.\n\n".repeat(1500) + "The last bell sounded.";
  const receipts = [currentReceipt(w.store, "chapters", context.productionId), currentReceipt(w.store, "story", context.productionId)];
  const one = turn(w.conversationId, context, { receipts, actions: [{ kind: "production-chapter", productionId: context.productionId,
    change: { operation: "edit", chapterId: "neap", changes: { body } }, checkReceiptIds: receipts.map(receipt => receipt.id) },
    { kind: "production-chapter", productionId: context.productionId, change: { operation: "edit", chapterId: "the-same-ink", changes: { body: "Three new words." } }, checkReceiptIds: receipts.map(receipt => receipt.id) }] });
  const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
  await appendTurn(w.log, one, prepared); await bindAll(w.lifecycle, prepared);
  const card = (await loaded(w.log)).actions[0]!;
  assert.equal(card.shown.body.family, "authored-diff");
  if (card.shown.body.family !== "authored-diff") throw new Error("Wrong review");
  assert.ok(card.shown.body.fields.some(field => field.after === body.slice(0, 19_999) + "…"));
  const full = await w.gate.project(card.authority.id);
  assert.ok(full.review.targets.some(target => target.fields.some(field => field.proposed === body)));
  const words = measuredChapterWords(card);
  assert.equal(words[0]!.before, countWords(before.body));
  assert.equal(words[0]!.after, 6004, "the count includes prose beyond the 20k excerpt");
  assert.deepEqual(proposedChapterWords(full.review.targets), words);
  const cards = (await loaded(new WorldChatStore(w.log.dir))).actions;
  assert.deepEqual(measuredChapterWords(cards[0]!), words, "journal reload retains exact counts");
  assert.equal(chapterWordTotal(proposedBatchWords(cards)).after, 6007);
  const report = assembleContext({ candidates: [], messages: [], tombstones: [], currentUserMessage: "How many words?", currentUserMessageId: newId("msg"), actions: cards }).actionReceipts;
  assert.match(report, /"after":6004/);
  assert.match(report, /"proposedBatchWords":\{"before":\d+,"after":6007/);
  assert.ok(!report.includes("The last bell sounded"), "count receipts add no manuscript text");
  const large: ConversationActionCard = { ...card, targets: Array.from({ length: 100 }, (_, i) => ({ kind: "chapter", id: `chapter-${i}`, label: "Long title ".repeat(9) })),
    shown: { ...card.shown, body: { family: "authored-diff", conflicts: [], openChoices: [], fields: Array.from({ length: 100 }, (_, i) => ({
      label: CHAPTER_WORD_COUNT_LABEL + i + "Long title ".repeat(9), before: "0", after: "100",
    })) } } };
  const bounded = assembleContext({ candidates: [], messages: [], tombstones: [], currentUserMessage: "Report?", currentUserMessageId: newId("msg"), actions: [large] }).actionReceipts;
  assert.ok(bounded.includes(card.actionId), "a large outline must retain the action receipt");
  assert.match(bounded, /"proposedWordTotal":\{"before":0,"after":10000,"delta":10000\}/);
  assert.match(bounded, /"omittedChapterCounts":92/);
  assert.ok(bounded.length <= 12000);
  assert.equal((await openChapter(w.store, context.productionId, "neap")).body, before.body, "staging leaves saved prose unchanged");
  assert.equal((await decide(w.lifecycle, w.log, cards[1]!, "deny")).status, "denied");
  assert.equal(chapterWordTotal(proposedBatchWords((await loaded(w.log)).actions)).after, 6004);
  assert.equal((await openChapter(w.store, context.productionId, "the-same-ink")).body, otherBefore.body);
  assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
  assert.equal((await openChapter(w.store, context.productionId, "neap")).body.trim(), body);
  assert.equal(w.store.getBundle().productions.find(p => p.meta.id === context.productionId)!.chapters.find(c => c.id === "neap")!.words, 6004);
  assert.deepEqual(measuredChapterWords((await loaded(new WorldChatStore(w.log.dir))).actions[0]!), words);
});

describe("saved sibling proposal review (#1740)", () => {
  async function siblings() {
    const w = await setup();
    const productionId = await createProduction(w.store, { title: "Sibling review", medium: "story" });
    const receipts = [currentReceipt(w.store, "story", productionId), currentReceipt(w.store, "chapters", productionId), currentReceipt(w.store, "sheets")];
    const checkReceiptIds = receipts.map(receipt => receipt.id);
    const oneTurn = turn(w.conversationId, { kind: "production", productionId }, { receipts, actions: [
      { kind: "production-overview", productionId, changes: { logline: "A bell rings early." }, checkReceiptIds },
      { kind: "production-prose-style", productionId, changes: { voice: "Spare and direct." }, checkReceiptIds },
      { kind: "production-chapter", productionId, change: { operation: "outline", chapters: [{ title: "The bell", synopsis: "A bell rings." }] }, checkReceiptIds },
    ] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    return { ...w, productionId, cards: (await loaded(w.log)).actions };
  }

  it("leaves unchanged style and outline ready to approve after overview acceptance (turn 270e)", async () => {
    const w = await siblings();
    assert.equal((await decide(w.lifecycle, w.log, w.cards[0]!)).status, "completed");
    for (const card of w.cards.slice(1)) {
      assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
      assert.equal((await loaded(w.log)).actions.find(action => action.actionId === card.actionId)!.status, "completed");
    }
    const production = w.store.getBundle().productions.find(p => p.meta.id === w.productionId)!;
    assert.equal(production.proseStyle!.voice, "Spare and direct.");
    assert.equal(production.chapters[0]!.title, "The bell");
  });

  it("still discards a draft whose own target changed", async () => {
    const w = await siblings(), card = w.cards[0]!;
    const target = (await w.gate.readManifest(card.authority.id)).targets[0]!.path;
    await w.store.ownedWrite(() => writeFile(join(w.store.dir, target), JSON.stringify({ version: 1, logline: "A human edit." })));
    assert.equal((await decide(w.lifecycle, w.log, card)).reason, "stale");
    assert.equal((await w.gate.listOpen()).some(p => p.id === card.authority.id), false);
  });

  it("still discards a chapter whose cited cast changed", async () => {
    const w = await siblings(), card = w.cards[2]!;
    w.store.getBundle().sheets.find(sheet => sheet.id === "maren-kest")!.retired = true;
    assert.equal((await decide(w.lifecycle, w.log, card)).reason, "stale");
    assert.equal((await w.gate.listOpen()).some(p => p.id === card.authority.id), false);
  });

  it("still refuses a sibling when something outside its turn moved the story too", async () => {
    const w = await siblings();
    assert.equal((await decide(w.lifecycle, w.log, w.cards[0]!)).status, "completed");
    await createChapter(w.store, w.productionId, { title: "From elsewhere", order: 9 });
    assert.notEqual((await decide(w.lifecycle, w.log, w.cards[1]!)).status, "completed");
  });

  it("still refuses a sibling whose own cited inputs changed, in chat and at native acceptance", async () => {
    const w = await siblings(), card = w.cards[2]!;
    assert.equal((await decide(w.lifecycle, w.log, w.cards[0]!)).status, "completed");
    const precondition = await savedStoryProposalPrecondition(w.store, await w.gate.readManifest(card.authority.id));
    assert.ok(precondition);
    await w.store.retire("characters/maren-kest.md", "test");
    assert.equal((await acceptDecided(w.gate, card.authority.id, precondition)).status, "stale");
    assert.notEqual((await decide(w.lifecycle, w.log, card)).status, "completed");
    assert.equal(w.store.getBundle().productions.find(p => p.meta.id === w.productionId)!.chapters.length, 0);
  });
});

it("reviews a custom sheet through a World Chat decision before changing the library", async () => {
  const { registry } = await mythology();
  const w = await setup({ kind: "world" }, {}, undefined, NOW, registry);
  const receipts = [currentReceipt(w.store, "sheets"), currentReceipt(w.store, "canon")];
  const one = turn(w.conversationId, w.entryContext, { receipts, actions: [
    ModelWorldChatActionSchema.parse({ kind: "sheet", checkReceiptIds: receipts.map(row => row.id),
      change: { operation: "create-extension", type: deity, title: river.title, values: river.values } }),
  ] });
  const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
  await appendTurn(w.log, one, prepared);
  await bindAll(w.lifecycle, prepared);
  const card = (await loaded(w.log)).actions[0]!;
  assert.equal(card.status, "pending", JSON.stringify(card));
  assert.equal((await sheetLibrary(w.store.dir, registry)).records.length, 0);
  assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
  assert.deepEqual((await sheetLibrary(w.store.dir, registry)).records[0]?.entry, river);
});

describe("sibling sheet cards (issue 3213)", () => {
  const location = (name: string, look = `${name} in the fog.`) => ({ operation: "create", sheetType: "location", name, region: "Slackwater",
    canonRules: [], links: [], sections: [{ heading: "Look", body: look }, { heading: "Sound", body: "A quiet bell." }, { heading: "Customs", body: "Share the warning." }] });
  async function siblings(changes: readonly Record<string, unknown>[]) {
    const w = await setup();
    const receipts = [currentReceipt(w.store, "sheets"), currentReceipt(w.store, "canon")];
    const checkReceiptIds = receipts.map(receipt => receipt.id);
    const oneTurn = turn(w.conversationId, w.entryContext, { receipts,
      actions: changes.map(change => ModelWorldChatActionSchema.parse({ kind: "sheet", checkReceiptIds, change })) });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    return { ...w, cards: (await loaded(w.log)).actions };
  }
  const open = async (w: Awaited<ReturnType<typeof siblings>>, card: ConversationActionCard) =>
    (await w.gate.listOpen()).some(proposal => proposal.id === card.authority.id);

  it("completes every sheet card of one turn when they are approved in turn", async () => {
    const names = ["Harbour steps", "Quay gate", "Net loft"];
    const w = await siblings(names.map(name => location(name)));
    assert.equal(w.cards.length, 3);
    for (const card of w.cards) {
      assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
      assert.equal((await loaded(w.log)).actions.find(action => action.actionId === card.actionId)!.status, "completed");
    }
    for (const name of names) assert.ok(w.store.getBundle().sheets.some(sheet => sheet.name === name), name);
  });

  it("still discards the next card when a sheet was created outside the turn", async () => {
    const w = await siblings([location("Harbour steps"), location("Quay gate")]);
    assert.equal((await decide(w.lifecycle, w.log, w.cards[0]!)).status, "completed");
    const elsewhere = await createSheetFromSentence(w.store, w.gate, { sheetType: "location", name: "Rope walk", sentence: "A long shed for laying rope." });
    assert.equal((await acceptDecided(w.gate, elsewhere.proposal.id)).status, "accepted");
    assert.equal((await decide(w.lifecycle, w.log, w.cards[1]!)).reason, "stale");
    assert.equal(await open(w, w.cards[1]!), false);
    assert.equal(w.store.getBundle().sheets.some(sheet => sheet.name === "Quay gate"), false);
  });

  it("still discards an edit whose own sheet a sibling edit already changed", async () => {
    const w = await siblings([
      location("Harbour steps"),
      { operation: "edit", sheetType: "location", sheetId: "the-weigh-house", changes: { region: "Upper town" } },
      { operation: "edit", sheetType: "location", sheetId: "the-weigh-house", changes: { sections: [{ heading: "Sound", body: "Scales clank." }] } },
    ]);
    assert.equal((await decide(w.lifecycle, w.log, w.cards[0]!)).status, "completed");
    assert.equal((await decide(w.lifecycle, w.log, w.cards[1]!)).status, "completed", "a sibling create alone does not stop an edit");
    assert.equal((await decide(w.lifecycle, w.log, w.cards[2]!)).reason, "stale");
    assert.equal(await open(w, w.cards[2]!), false);
    const live = await readFile(join(w.store.dir, "locations", "the-weigh-house.md"), "utf8");
    assert.match(live, /region: Upper town/);
    assert.doesNotMatch(live, /Scales clank/);
  });

  it("still discards a create whose file a same-named sibling already made", async () => {
    const w = await siblings([location("Harbour steps"), location("Harbour steps", "Other steps, further out.")]);
    const [first, second] = await Promise.all(w.cards.map(card => w.gate.readManifest(card.authority.id)));
    assert.equal(first!.targets[0]!.path, second!.targets[0]!.path);
    assert.equal((await decide(w.lifecycle, w.log, w.cards[0]!)).status, "completed");
    assert.equal((await decide(w.lifecycle, w.log, w.cards[1]!)).reason, "stale");
    assert.equal(await open(w, w.cards[1]!), false);
    assert.doesNotMatch(await readFile(join(w.store.dir, first!.targets[0]!.path), "utf8"), /Other steps/);
  });

  it("still refuses a card when a sheet from outside the turn lands while it is accepted", async () => {
    const w = await siblings([location("Harbour steps"), location("Quay gate")]);
    assert.equal((await decide(w.lifecycle, w.log, w.cards[0]!)).status, "completed");
    const accept = w.gate.accept.bind(w.gate);
    // After the sibling check has read the change log, before the gate runs the card's precondition.
    w.gate.accept = async (proposalId, opts) => {
      if (proposalId === w.cards[1]!.authority.id) {
        const elsewhere = await createSheetFromSentence(w.store, w.gate, { sheetType: "location", name: "Rope walk", sentence: "A long shed for laying rope." });
        assert.equal((await accept(elsewhere.proposal.id)).status, "accepted");
      }
      return accept(proposalId, opts);
    };
    assert.equal((await decide(w.lifecycle, w.log, w.cards[1]!)).status, "stale");
    assert.equal(await open(w, w.cards[1]!), false);
    assert.ok(w.store.getBundle().sheets.some(sheet => sheet.name === "Rope walk"));
    assert.equal(w.store.getBundle().sheets.some(sheet => sheet.name === "Quay gate"), false);
  });

  it("still discards a create whose id a sibling of another type took", async () => {
    const w = await siblings([location("Harbour"), { operation: "create", sheetType: "character", name: "Harbour", role: "Harbour watch",
      canonRules: [], links: [], sections: [{ heading: "Essence", body: "The watch." }, { heading: "Appearance", body: "Oilskins." }] }]);
    const [first, second] = await Promise.all(w.cards.map(card => w.gate.readManifest(card.authority.id)));
    const id = first!.targets[0]!.path.replace(/^locations\/|\.md$/g, "");
    assert.equal(second!.targets[0]!.path, `characters/${id}.md`);
    assert.equal((await decide(w.lifecycle, w.log, w.cards[0]!)).status, "completed");
    const refused = await decide(w.lifecycle, w.log, w.cards[1]!);
    assert.equal(refused.reason, "stale");
    assert.equal(refused.detail, "Another sheet now has this name.");
    assert.equal(await open(w, w.cards[1]!), false);
    assert.deepEqual(w.store.getBundle().sheets.filter(sheet => sheet.id === id).map(sheet => sheet.type), ["location"]);
  });
});

it("reports sheets and canon together for a chapter with draws (#1911, #1741)", async () => {
  const context = { kind: "production" as const, productionId: "the-ledger-of-nights" };
  const w = await setup(context);
  const receipts = [currentReceipt(w.store, "chapters", context.productionId), currentReceipt(w.store, "story", context.productionId)];
  const action = ModelWorldChatActionSchema.parse({ kind: "production-chapter", productionId: context.productionId,
    change: { operation: "edit", chapterId: "neap", changes: { draws: { sheets: [], canon: [] } } },
    checkReceiptIds: receipts.map(receipt => receipt.id) });
  assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, context, { receipts, actions: [action] })), error => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /requires the complete current sheets read/);
    assert.match(error.message, /requires the complete current canon read/);
    return true;
  });
});

it("fences chapter viewpoints and refuses invalid edits before completing the turn (#967)", async () => {
  const context = { kind: "production" as const, productionId: "the-ledger-of-nights" };
  const w = await setup(context);
  const receipts = [currentReceipt(w.store, "chapters", context.productionId), currentReceipt(w.store, "story", context.productionId)];
  const action = {
    kind: "production-chapter" as const, productionId: context.productionId,
    change: { operation: "edit" as const, chapterId: "neap", changes: { viewpointCharacter: "maren" } },
    checkReceiptIds: receipts.map((receipt) => receipt.id),
  };
  const oneTurn = turn(w.conversationId, context, { receipts, actions: [action] });
  assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, oneTurn), /requires the complete current sheets read/);
  receipts.push(currentReceipt(w.store, "sheets"));
  action.checkReceiptIds = receipts.map((receipt) => receipt.id);
  const before = (await loaded(w.log)).seq;
  assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, {
    ...oneTurn, actions: [{ ...action, change: { ...action.change, changes: { viewpointCharacter: "Unknown person" } } }],
  }), /Choose a character from the cast/);
  assert.equal((await loaded(w.log)).seq, before);
  const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
  assert.ok(prepared[0]!.intent.baseObservations.some((observation) => observation.requirement === "sheets"));
  w.store.getBundle().sheets.find((sheet) => sheet.id === "maren-kest")!.retired = true;
  assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, {
    ...oneTurn, actions: [{ ...action, change: { operation: "outline", chapters: [{ title: "Opening", synopsis: "A plan.", viewpointCharacter: "maren" }] } }],
  }), /sheets read is no longer current/);
  await appendTurn(w.log, oneTurn, prepared);
  // The reason, not "could not prepare" (issue 1883): a stale read is Arke's to read again.
  await assert.rejects(bindAll(w.lifecycle, prepared), /sheets changed after this action was prepared/);
});

it("shows every omitted viewpoint beyond the card title limit (#967)", async () => {
  const context = { kind: "production" as const, productionId: "the-ledger-of-nights" };
  const w = await setup(context);
  const receipts = [currentReceipt(w.store, "chapters", context.productionId), currentReceipt(w.store, "story", context.productionId), currentReceipt(w.store, "sheets")];
  const action = ModelWorldChatActionSchema.parse({
    kind: "production-chapter", productionId: context.productionId, checkReceiptIds: receipts.map((receipt) => receipt.id),
    change: { operation: "outline", chapters: Array.from({ length: 20 }, (_, index) => ({
      title: `${index + 1} ${"Long chapter title ".repeat(10)}`, synopsis: "The chapter is retained.", viewpointCharacter: "close third",
    })) },
  });
  const oneTurn = turn(w.conversationId, context, { receipts, actions: [action] });
  const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
  await appendTurn(w.log, oneTurn, prepared);
  await bindAll(w.lifecycle, prepared);
  const card = (await loaded(w.log)).actions[0]!;
  assert.equal(card.shown.body.family, "authored-diff");
  if (card.shown.body.family !== "authored-diff") throw new Error("wrong review body");
  const notice = card.shown.body.fields.find((field) => field.label === "Viewpoint characters")!.after!;
  assert.ok(notice.length > 200);
  for (let index = 1; index <= 20; index++) assert.ok(notice.includes(`chapter ${index}`));
});

describe("turn-local scene action sequencing (#1417)", () => {
  const context = { kind: "scene" as const, productionId: PRODUCTION, sceneId: "sc_04" };
  const scene = (w: Awaited<ReturnType<typeof setup>>) => w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!.scenes.find(s => s.id === context.sceneId)!;
  it("keeps the animatic read separate from a scene command receipt (#3829)", async () => {
    const w = await setup(context);
    const leases = new QueryLeaseRegistry(() => w.store.worldId);
    const lease = leases.mint({ worldId: w.store.worldId, conversationId: w.conversationId, runId: newId("run"), productionId: PRODUCTION });
    const retrieval = new WorldChatRetrieval({ leases, getBundle: () => w.store.getBundle(), getIndex: () => null,
      attachments: new WorldChatAttachmentStore(w.store.dir), findAttachment: async () => null });
    const args = { productionId: PRODUCTION, sceneId: context.sceneId };
    const { result, receipt } = await retrieval.call(lease.token, "get_scene_animatic", args);
    assert.equal(receipt.complete, true);
    assert.equal(receipt.target?.id, "saltlight:sc_04:animatic");
    await appendTurn(w.log, turn(w.conversationId, context, { receipts: [receipt] }), []);
    const reply = projectWorkspace(await loaded(w.log), new Map()).messages.at(-1)!;
    assert.deepEqual(reply.filmReview, { kind: "animatic", ...args });
    assert.match(JSON.stringify((result as ArkeTargetReadPage).items), /"status":"unavailable"/);
    await assert.rejects(retrieval.call(lease.token, "get_scene_animatic", { ...args, approve: true }));
    const edit = (check: WorldChatCheckReceipt) => prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, context, {
      receipts: [check], actions: [{ kind: "production-scene-command", ...args,
        command: { kind: "edit-scene", synopsis: "A changed scene." }, checkReceiptIds: [check.id] }],
    }));
    assert.throws(() => edit(receipt), /requires the complete current scenes read/);
    assert.equal(edit((await retrieval.call(lease.token, "get_scene", args)).receipt).length, 1);
    assert.equal((await loaded(w.log)).actions.length, 0);
  });

  async function insertThenPrompt(bind = true) {
    const w = await setup(context), before = structuredClone(scene(w));
    const { id: _id, number: _number, visualFacts: _facts, ...shot } = orderedShots(before)[0]!;
    const receipt = currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`);
    const input = turn(w.conversationId, context, { receipts: [receipt], actions: [
      ModelWorldChatActionSchema.parse({ kind: "production-scene-command", productionId: PRODUCTION, sceneId: context.sceneId,
        ref: "insert", command: { kind: "insert-shot", at: { after: orderedShots(before)[2]!.id }, shot: { ...shot, title: "New low angle" } }, checkReceiptIds: [receipt.id] }),
      ModelWorldChatActionSchema.parse({ kind: "production-scene-command", productionId: PRODUCTION, sceneId: context.sceneId,
        ref: "prompt", after: ["insert"], command: { kind: "set-prompt-override", shotId: "ref:insert", text: "Low angle, looking up at the bell." }, checkReceiptIds: [receipt.id] }),
    ] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, input);
    await appendTurn(w.log, input, prepared);
    if (bind) await bindAll(w.lifecycle, prepared);
    return { w, before, prepared, cards: (await loaded(w.log)).actions };
  }
  it("previews two ordered cards with one fixed new shot and requires both approvals", async () => {
    const { w, before, prepared, cards } = await insertThenPrompt();
    assert.equal(cards.length, 2);
    assert.deepEqual(cards[1]!.dependencies, [cards[0]!.actionId]);
    assert.deepEqual(cards[1]!.availableDecisions, ["deny"]);
    assert.match(cards[1]!.blockedReason ?? "", /required action|waiting/i);
    const first = prepared[0]!.payload, second = prepared[1]!.payload;
    assert.equal(first.kind, "world-chat-production-scene-command"); assert.equal(second.kind, first.kind);
    if (first.kind !== "world-chat-production-scene-command" || second.kind !== first.kind) throw new Error("wrong action kind");
    const newShot = orderedShots(first.scenePlan!.after).find(shot => !orderedShots(before).some(old => old.id === shot.id))!;
    assert.equal(second.action.commands![0]!.kind, "set-prompt-override");
    assert.ok(JSON.stringify(second.action).includes(newShot.id));
    assert.ok(JSON.stringify(cards[1]!.shown.productionPreview).includes("Low angle, looking up at the bell."));
    assert.deepEqual(scene(w), before, "preparation and binding do not edit the scene");
    assert.equal((await decide(w.lifecycle, w.log, cards[1]!)).reason, "dependency-blocked");
    assert.equal((await decide(w.lifecycle, w.log, cards[0]!)).status, "completed");
    assert.equal(orderedShots(scene(w)).find(shot => shot.id === newShot.id)!.promptOverride?.text, shotPrompt(before), "the first approval does not apply its dependent's prompt");
    assert.equal((await decide(w.lifecycle, w.log, cards[1]!)).status, "completed");
    assert.equal(orderedShots(scene(w)).find(shot => shot.id === newShot.id)!.promptOverride?.text, "Low angle, looking up at the bell.");
    assert.equal(scene(w).version, before.version + 2);
  });
  it("previews the first screenplay, cast and four linked shots on one scene card (#3829)", async () => {
    const entry = { ...context, sceneId: "sc_07" };
    const w = await setup(entry, {}, async dir => {
      const path = join(dir, "productions", PRODUCTION);
      const meta = join(path, "production.json");
      await writeFile(meta, JSON.stringify({ ...JSON.parse(await readFile(meta, "utf8")), kind: "film" }));
      await writeFile(join(path, "scenes", "07-the-crossing.json"), JSON.stringify({
        id: entry.sceneId, number: 7, slug: "the-crossing", title: "The crossing", status: "draft", version: 1, shots: [],
      }));
    });
    const current = () => w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!.scenes.find(s => s.id === entry.sceneId)!;
    assert.match(describeEntryContext(entry, w.store.getBundle()), /one card.*insert-shot.*set-beat-line.*ref:door/);
    const receipt = currentReceipt(w.store, "scenes", `${PRODUCTION}:${entry.sceneId}`);
    const common = { kind: "production-scene-command", productionId: PRODUCTION, sceneId: entry.sceneId, checkReceiptIds: [receipt.id] };
    const cast = { "bray-half-hitch": {}, "maren-kest": {} };
    const shots = [
      ["door", "The kiosk shutters drop."],
      ["question", "One more crossing?", "bray-half-hitch"],
      ["answer", "Just one.", "maren-kest"],
      ["bell", "The bell rings."],
    ] as const;
    const actions = [{ ...common, command: { kind: "edit-scene", cast } },
      ...shots.flatMap(([ref, text, speaker], index) => [
        { ...common, ref, command: { kind: "insert-shot", at: index ? { after: "ref:" + shots[index - 1]![0] } : { atStart: true },
          shot: { title: ref, description: speaker ? "Close on @" + speaker : text, durationSec: 4 } } },
        { ...common, command: { kind: "set-beat-line", shotId: "ref:" + ref, text, speaker } },
      ])];
    const parsed = parseTurnResult(JSON.stringify({ reply: "Review the crossing.", candidateOperations: [], groupOperations: [], actions }), true);
    assert.ok(parsed.ok);
    const input = turn(w.conversationId, entry, { receipts: [receipt], actions: parsed.value.actions });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, input);
    assert.equal(prepared.length, 1);
    await appendTurn(w.log, input, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions[0]!;
    assert.equal(orderedShots(current()).length, 0);
    const preview = card.shown.productionPreview;
    assert.ok(preview?.kind === "scene");
    assert.deepEqual(preview.after.cast, cast);
    assert.deepEqual(preview.after.script!.blocks.map(b => [b.text, b.speaker]), shots.map(([, text, speaker]) => [text, speaker]));
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    const saved = current();
    assert.equal(saved.version, 2);
    assert.deepEqual(saved.cast, cast);
    assert.deepEqual(saved.script, preview.after.script);
    assert.deepEqual(orderedShots(saved).map(shot => shot.covers?.[0]?.blockId), saved.script!.blocks.map(block => block.id));
  });
  async function planExchange(plan: "letter" | "hold" = "letter") {
    const w = await setup(context);
    const production = w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!;
    const sceneFile = production.sceneFiles[context.sceneId]!;
    const relative = `productions/${PRODUCTION}/scenes/${sceneFile}.json`;
    const path = join(w.store.dir, relative);
    const raw = await readFile(path, "utf8");
    const record = JSON.parse(raw);
    const opening = { kind: "dialogue", id: "blk_opening", speaker: "maren-kest", text: "Don't move." };
    record.script = { blocks: [
      opening,
      { kind: "action", id: "blk_note", text: plan === "letter" ? "A sealed letter lies between them on the table." : "Neither of them moves." },
      { kind: "dialogue", id: "blk_first", speaker: "maren-kest", text: "You knew." },
      { kind: "dialogue", id: "blk_second", speaker: "tomas", text: "You knew." },
    ] };
    record.shots[0].covers = [{ blockId: opening.id, textDigest: "sha256:" + createHash("sha256").update(opening.text).digest("hex") }];
    record.shots[0].audio = { kind: "vo", speaker: opening.speaker, line: opening.text };
    record.shots[0].durationSec = 4;
    record.score = { locks: [{ kind: "light", text: "Keep the harbour lamps lit." }],
      lines: { blk_opening: { pauseSec: 2 }, blk_first: { playing: "Wait for him to turn." } } };
    await w.store.commit({ kind: "dialogue-fixture", source: "test", files: [{ path: relative, action: "replace",
      baseHash: `sha256:${createHash("sha256").update(raw).digest("hex")}`, content: JSON.stringify(record) }] });
    const before = structuredClone(scene(w));
    // The exchange starts after an already voiced shot. Hold the reaction for two seconds after the line.
    const { bytes, spool, tools } = await testRecording(join(w.store.dir, "opening.webm"), n => Math.round(Math.sin(n / 9) * 3000));
    const base = { worldId: w.store.worldId, productionId: PRODUCTION };
    const voice = await keepPerformanceRecording(w.store, tools, spool, { ...base, kind: "keep-performance-recording",
      requestId: ulid(), sceneId: before.id, shotId: record.shots[0].id, blockId: opening.id, expectedSceneVersion: before.version,
      spoolId: "00000000-0000-4000-8000-000000000000", captureBasis: "self" }, async () => opening.text);
    await reviewPerformance(w.store, { ...base, kind: "review-performance", requestId: ulid(), decision: "accept",
      performanceId: voice.id, expectedSelectionHash: production.performanceReview.selectionHash, expectedReviewHash: production.performanceReview.reviewHash });
    const film = (store: WorldStore) => store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!;
    const review = structuredClone(film(w.store).performanceReview);
    assert.equal(Object.values(review.selections).find(entry => entry.target.blockId === opening.id)?.performanceId, voice.id);
    const checkOpening = async (store: WorldStore) => {
      const current = film(store);
      const kept = current.scenes.find(item => item.id === before.id)!;
      const first = orderedShots(kept)[0]!;
      assert.equal(first.audio?.kind, "vo");
      assert.equal(first.durationSec, 4);
      assert.equal(kept.score?.lines?.[opening.id]?.pauseSec, 2);
      assert.deepEqual(current.performanceReview, review);
      assert.ok(currentPerformanceTarget(store, voice.target));
      assert.deepEqual(current.performances.find(item => item.id === voice.id), voice);
      assert.deepEqual(await readFile(join(store.dir, "productions", PRODUCTION, "performances", voice.id, voice.file)), bytes);
      assert.deepEqual(current.takes, production.takes);
    };
    const leases = new QueryLeaseRegistry(() => w.store.worldId);
    const retrieval = new WorldChatRetrieval({ leases, getBundle: () => w.store.getBundle(), getIndex: () => null,
      attachments: new WorldChatAttachmentStore(w.store.dir), findAttachment: async () => null });
    type Link = { blockId: string; textDigest: string };
    const read = async () => {
      const lease = leases.mint({ worldId: w.store.worldId, conversationId: w.conversationId, runId: newId("run"), productionId: PRODUCTION });
      const args = { productionId: PRODUCTION, sceneId: context.sceneId };
      let page = await retrieval.call(lease.token, "get_scene", args);
      const rows = [...(page.result as ArkeTargetReadPage).items];
      while (page.receipt.nextCursor) {
        page = await retrieval.call(lease.token, "get_scene", { ...args, cursor: page.receipt.nextCursor });
        rows.push(...(page.result as ArkeTargetReadPage).items);
      }
      assert.equal(page.receipt.complete, true);
      return { items: rows as Array<{ kind?: string; citation?: Link; shot?: unknown }>, receipt: page.receipt };
    };
    const { items, receipt } = await read();
    const citations = new Map(items.flatMap(row =>
      row.citation ? [[row.citation.blockId, row.citation] as const] : []));
    const note = citations.get("blk_note")!, first = citations.get("blk_first")!, second = citations.get("blk_second")!;
    assert.equal(citations.size, 4);
    assert.equal(first.textDigest, second.textDigest);
    assert.notEqual(first.textDigest, note.textDigest);
    const last = orderedShots(before).at(-1)!.id;
    const insert = (ref: string, after: string, camera: string, description: string, ...covers: Link[]) =>
      ModelWorldChatActionSchema.parse({ kind: "production-scene-command", productionId: PRODUCTION, sceneId: context.sceneId,
        ref, command: { kind: "insert-shot", at: { after }, shot: { title: ref, description, camera, covers } }, checkReceiptIds: [receipt.id] });
    const prepare = (...actions: ModelWorldChatAction[]) => {
      const input = turn(w.conversationId, context, { receipts: [receipt], actions });
      return { input, prepared: prepareWorldChatActions(w.store, w.lifecycle, input) };
    };
    for (const invalid of [[{ ...first, textDigest: note.textDigest }], [second, second], [{ ...first, blockId: "blk_absent" }]]) {
      assert.throws(() => prepare(insert("wrong", last, "Wide", "The table", ...invalid)), /current citation/);
    }
    // A valid shorter stored digest still works, as it does in Read.
    assert.equal(prepare(insert("held", last, "Wide", "Let the silence play", { ...first, textDigest: first.textDigest.slice(0, 20) })).prepared.length, 1);
    const reverse = "B · over Maren, eye level";
    const wide = "A · hold both at eye level";
    const { input, prepared } = plan === "hold" ? prepare(
      insert("hold", last, wide, "Maren waits for an answer", note, first),
      insert("answer", "ref:hold", wide, "Tomas repeats her words quietly", second),
    ) : prepare(
      insert("table", last, "A · wide", "Hold both sides of the table", note),
      insert("accusation", "ref:table", "C · over Tomas, eye level", "Maren leans in", first),
      insert("reaction", "ref:accusation", reverse, "Tomas hears her last word", first),
      insert("seal", "ref:reaction", "D · insert", "The seal is broken", note),
      insert("reply", "ref:seal", reverse, "Tomas answers", second),
    );
    assert.equal(prepared.length, 1);
    await appendTurn(w.log, input, prepared);
    await bindAll(w.lifecycle, prepared);
    assert.deepEqual(scene(w), before);
    await checkOpening(w.store);
    return { w, before, path, sceneFile, read, checkOpening, card: (await loaded(w.log)).actions[0]! };
  }
  it("keeps a held two-shot without adding an insert or a second card on review (#3851)", async () => {
    const { w, before, card, read, checkOpening } = await planExchange("hold");
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    const saved = structuredClone(scene(w));
    const added = orderedShots(saved).slice(orderedShots(before).length);
    assert.deepEqual(added.map(shot => shot.title), ["hold", "answer"]);
    assert.deepEqual(sceneSetUps(added, undefined).setUps.map(setUp => setUp.shotIds), [added.map(shot => shot.id)]);

    // On the next request the scripted responder sees both links on the same camera.
    const { items, receipt } = await read();
    assert.deepEqual(items.filter(row => row.kind === "shot").slice(-2).map(row => row.shot), added);
    assert.deepEqual(added.map(shot => shot.covers?.map(link => link.blockId)), [["blk_note", "blk_first"], ["blk_second"]]);
    const enough = turn(w.conversationId, context, { receipts: [receipt], actions: [] });
    assert.deepEqual(prepareWorldChatActions(w.store, w.lifecycle, enough), []);
    assert.equal((await loaded(w.log)).actions.length, 1);
    assert.deepEqual(scene(w), saved);
    await checkOpening(w.store);
  });

  it("links each dialogue angle to its own occurrence and the reaction to the same reading on one card (#3851)", async () => {
    const { w, before, sceneFile, card, checkOpening } = await planExchange();
    const approve = { kind: "conversation-action-decide" as const, worldId: card.worldId, conversationId: card.conversationId,
      actionId: card.actionId, requestId: ulid(), decision: "approve" as const,
      expectedConversationSeq: (await loaded(w.log)).seq, expectedStatus: "pending" as const };
    assert.equal((await w.lifecycle.decide(approve)).status, "completed");
    assert.equal((await w.lifecycle.decide(approve)).deduplicated, true);
    await checkOpening(w.store);
    const saved = scene(w);
    assert.deepEqual(saved.script, before.script);
    assert.deepEqual(saved.score, before.score);
    assert.equal(scoreCoverage(saved).get("blk_opening")?.[0]?.status, "fresh");
    // Structural edits number the scene from one. Preserve each shot ID and all authored fields.
    assert.deepEqual(orderedShots(saved).slice(0, -5), orderedShots(before).map((shot, i) => ({ ...shot, number: i + 1 })));
    const links = scoreCoverage(saved);
    assert.deepEqual(links.get("blk_first")?.map(link => [link.shot.title, link.status]), [["accusation", "fresh"], ["reaction", "fresh"]]);
    assert.deepEqual(links.get("blk_second")?.map(link => [link.shot.title, link.status]), [["reply", "fresh"]]);
    assert.equal(links.get("blk_first")![1]!.shot.camera, links.get("blk_second")![0]!.shot.camera);
    assert.equal(saved.version, before.version + 1);
    await w.store.close();
    const reopened = await WorldStore.open(w.store.dir, { clock: NOW });
    closeOnCleanup(() => reopened.close());
    const current = () => reopened.getBundle().productions.find(p => p.meta.id === PRODUCTION)!.scenes.find(s => s.id === context.sceneId)!;
    assert.deepEqual(current(), saved);
    await checkOpening(reopened);
    await restoreScene(reopened, { productionId: PRODUCTION, sceneFile, version: before.version });
    await checkOpening(reopened);
    assert.deepEqual(current().script, before.script);
    assert.deepEqual(current().score, before.score);
    assert.equal(scoreCoverage(current()).get("blk_opening")?.[0]?.status, "fresh");
    assert.deepEqual(orderedShots(current()), orderedShots(before));
  });
  it("leaves the exchange untouched when the director declines or the script changes before approval (#3851)", async () => {
    const denied = await planExchange();
    assert.equal((await decide(denied.w.lifecycle, denied.w.log, denied.card, "deny")).status, "denied");
    assert.deepEqual(scene(denied.w), denied.before);
    await denied.checkOpening(denied.w.store);
    const { w, before, path, card, checkOpening } = await planExchange();
    const blocks = before.script!.blocks.map(block => block.id === "blk_first" ? { ...block, text: "Did you know?" } : block);
    // An external edit can change the words without advancing the version.
    await w.store.ownedWrite(() => writeFile(path, JSON.stringify({ ...before, script: { blocks } })));
    assert.equal((await decide(w.lifecycle, w.log, card)).reason, "stale");
    assert.deepEqual(scene(w).script?.blocks, blocks);
    await checkOpening(w.store);
    assert.deepEqual(orderedShots(scene(w)), orderedShots(before));
  });
  it("adds several new shots in order on one card, each placed after the one before it (issue 3084)", async () => {
    const w = await setup(context), before = structuredClone(scene(w));
    const { id: _id, number: _number, visualFacts: _facts, ...shot } = orderedShots(before)[0]!;
    const last = orderedShots(before).at(-1)!.id;
    const receipt = currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`);
    // The pattern the action guide teaches: one action per new shot, each with a ref and no after,
    // so they share a card, and each next one at after the previous one's ref.
    const insert = (ref: string, at: { after: string }, title: string) => ModelWorldChatActionSchema.parse({ kind: "production-scene-command",
      productionId: PRODUCTION, sceneId: context.sceneId, ref, command: { kind: "insert-shot", at, shot: { ...shot, title } }, checkReceiptIds: [receipt.id] });
    const input = turn(w.conversationId, context, { receipts: [receipt], actions: [
      insert("lagoon", { after: last }, "The lagoon"), insert("phone", { after: "ref:lagoon" }, "The phone"), insert("door", { after: "ref:phone" }, "The door"),
    ] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, input);
    assert.equal(prepared.length, 1, "one card for the three shots");
    await appendTurn(w.log, input, prepared); await bindAll(w.lifecycle, prepared);
    const [card] = (await loaded(w.log)).actions;
    assert.equal((await decide(w.lifecycle, w.log, card!)).status, "completed");
    assert.deepEqual(orderedShots(scene(w)).map(one => one.title), [...orderedShots(before).map(one => one.title), "The lagoon", "The phone", "The door"]);
    assert.equal(scene(w).version, before.version + 1);
  });
  it("lands a card that waits on another and cites the scene's boards, shots or stage read (PR 3316's review)", async () => {
    // Arke reads the boards, sets the target on one card and rewrites a shot on the next: the second
    // card's reads are of the scene before the first, so they are checked against the scene it leaves.
    for (const requirement of ["boards", "shots", "stage"] as const) {
      const w = await setup(context), before = structuredClone(scene(w));
      const sceneRead = currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`);
      const target = `${PRODUCTION}:${context.sceneId}:${requirement}`;
      const scoped = { ...currentReceipt(w.store, "scenes", target), target: { requirement, id: target },
        observedRevisionOrDigest: currentWorldObservation(w.store, requirement, target)!.fence };
      const input = turn(w.conversationId, context, { receipts: [sceneRead, scoped], actions: [
        ModelWorldChatActionSchema.parse({ kind: "production-scene-command", productionId: PRODUCTION, sceneId: context.sceneId,
          ref: "first", command: { kind: "edit-scene", synopsis: "The bell, rung once." }, checkReceiptIds: [sceneRead.id] }),
        ModelWorldChatActionSchema.parse({ kind: "production-scene-command", productionId: PRODUCTION, sceneId: context.sceneId,
          ref: "second", after: ["first"], command: { kind: "set-prompt-override", shotId: orderedShots(before)[0]!.id, text: "Low, from the floor." },
          checkReceiptIds: [sceneRead.id, scoped.id] }),
      ] });
      const prepared = prepareWorldChatActions(w.store, w.lifecycle, input);
      await appendTurn(w.log, input, prepared); await bindAll(w.lifecycle, prepared);
      const cards = (await loaded(w.log)).actions;
      assert.equal(cards.length, 2, requirement);
      assert.equal((await decide(w.lifecycle, w.log, cards[0]!)).status, "completed", requirement);
      assert.equal((await decide(w.lifecycle, w.log, cards[1]!)).status, "completed", `${requirement}: not stale for its own dependency`);
      assert.equal(orderedShots(scene(w))[0]!.promptOverride?.text, "Low, from the floor.");
      assert.equal(scene(w).version, before.version + 2);
    }
  });
  function shotPrompt(before: ReturnType<typeof scene>) { return orderedShots(before)[0]!.promptOverride?.text; }
  for (const parentCompleted of [false, true]) it(`recovers an interrupted dependent binding with its parent ${parentCompleted ? "completed" : "pending"}`, async () => {
    const { w, before, prepared } = await insertThenPrompt(false);
    await w.lifecycle.bindIntent(prepared[0]!.intent, prepared[0]!.payload);
    if (parentCompleted) assert.equal((await decide(w.lifecycle, w.log, (await loaded(w.log)).actions[0]!)).status, "completed");
    const adapter = w.adapters.find(adapter => adapter.actionKind === prepared[1]!.intent.actionKind)!;
    await adapter.prepare!({ intent: prepared[1]!.intent, payload: prepared[1]!.payload });
    assert.equal(w.store.getBundle().meta.schemaVersion, 62);
    await assert.rejects(readWorldMeta(w.store.dir, { supports: 54 }), /newer Arke Studio/);
    await w.store.close();
    const reopened = await WorldStore.open(w.store.dir, { clock: NOW });
    closeOnCleanup(() => reopened.close());
    const lifecycle = new ConversationActionLifecycle({ worldPath: reopened.dir, worldId: reopened.worldId, now: NOW,
      adapters: worldChatActionAdapters(reopened, new ProposalManager(reopened), NOW) });
    assert.deepEqual(await lifecycle.recoverConversation(w.conversationId), { prepared: 1, reconciled: 0, failed: 0 });
    const cards = (await loaded(w.log)).actions;
    assert.deepEqual(cards[1]!.dependencies, [cards[0]!.actionId]);
    if (!parentCompleted) {
      assert.equal((await decide(lifecycle, w.log, cards[1]!)).reason, "dependency-blocked");
      assert.equal((await decide(lifecycle, w.log, cards[0]!)).status, "completed");
    }
    assert.equal((await decide(lifecycle, w.log, cards[1]!)).status, "completed");
    const actual = reopened.getBundle().productions.find(p => p.meta.id === PRODUCTION)!.scenes.find(s => s.id === context.sceneId)!;
    assert.equal(actual.version, before.version + 2);
    assert.equal(orderedShots(actual).find(s => !orderedShots(before).some(old => old.id === s.id))!.promptOverride?.text, "Low angle, looking up at the bell.");
  });
  it("keeps a denied dependency blocked and leaves all scene bytes unchanged", async () => {
    const { w, before, cards } = await insertThenPrompt();
    assert.equal((await decide(w.lifecycle, w.log, cards[0]!, "deny")).status, "denied");
    assert.equal((await decide(w.lifecycle, w.log, cards[1]!)).reason, "dependency-blocked");
    assert.deepEqual(scene(w), before);
  });
  it("refuses a fixed insert identity when another scene claimed it after preview", async () => {
    const { w, before, cards } = await insertThenPrompt();
    const production = w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!;
    const other = production.scenes.find(s => s.id !== context.sceneId)!;
    const { id: _id, number: _number, visualFacts: _facts, ...shot } = orderedShots(before)[0]!;
    await applySceneCommand(w.store, { productionId: PRODUCTION, sceneId: other.id, sceneFile: production.sceneFiles[other.id]!,
      baseVersion: other.version, command: { kind: "insert-shot", at: { atStart: true }, shot } });
    assert.equal((await decide(w.lifecycle, w.log, cards[0]!)).reason, "stale");
    assert.equal((await decide(w.lifecycle, w.log, cards[1]!)).reason, "dependency-blocked");
    assert.deepEqual(scene(w), before);
  });
  it("refuses a dependent whose parent's actual scene result changed", async () => {
    const { w, cards } = await insertThenPrompt();
    assert.equal((await decide(w.lifecycle, w.log, cards[0]!)).status, "completed");
    const production = w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!;
    await applySceneCommand(w.store, { productionId: PRODUCTION, sceneId: context.sceneId, sceneFile: production.sceneFiles[context.sceneId]!,
      baseVersion: scene(w).version, command: { kind: "edit-scene", synopsis: "A later human edit." } });
    const actual = structuredClone(scene(w));
    assert.equal((await decide(w.lifecycle, w.log, cards[1]!)).reason, "stale");
    assert.deepEqual(scene(w), actual);
  });
  it("groups three independent commands into one result preview and one version", async () => {
    const w = await setup(context), before = structuredClone(scene(w));
    const receipt = currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`), shots = orderedShots(before);
    const commands = [{ kind: "edit-shot" as const, shotId: shots[0]!.id, change: { description: "The whole room listens." } },
      { kind: "move-shot" as const, shotId: shots[0]!.id, to: { after: shots[1]!.id } },
      { kind: "set-prompt-override" as const, shotId: shots[0]!.id, text: "A low angle." }];
    const input = turn(w.conversationId, context, { receipts: [receipt], actions: commands.map(command => ({ kind: "production-scene-command", productionId: PRODUCTION,
      sceneId: context.sceneId, command, checkReceiptIds: [receipt.id] })) });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, input);
    assert.equal(prepared.length, 1);
    await appendTurn(w.log, input, prepared); await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions[0]!;
    assert.ok(JSON.stringify(card.shown.productionPreview).includes("The whole room listens."));
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    assert.equal(orderedShots(scene(w))[1]!.id, shots[0]!.id);
    assert.equal(orderedShots(scene(w))[1]!.promptOverride?.text, "A low angle.");
    assert.equal(scene(w).version, before.version + 1);
  });
  it("writes nothing when the last command fails an authoritative world check", async () => {
    const w = await setup(context), before = structuredClone(scene(w));
    const receipt = currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`);
    const input = turn(w.conversationId, context, { receipts: [receipt], actions: [{ kind: "production-scene-command", productionId: PRODUCTION, sceneId: context.sceneId,
      commands: [{ kind: "edit-shot", shotId: orderedShots(before)[0]!.id, change: { description: "Must not land." } },
        { kind: "edit-scene", inherits: { location: "never-there" } }], checkReceiptIds: [receipt.id] }] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, input);
    await appendTurn(w.log, input, prepared); await bindAll(w.lifecycle, prepared);
    assert.equal((await decide(w.lifecycle, w.log, (await loaded(w.log)).actions[0]!)).status, "failed");
    assert.deepEqual(scene(w), before);
  });
  it("rejects unknown turn refs before appending a preparation intent", async () => {
    const w = await setup(context), before = structuredClone(scene(w)), seq = (await loaded(w.log)).seq;
    const receipt = currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`);
    const input = turn(w.conversationId, context, { receipts: [receipt], actions: [{ kind: "production-scene-command", productionId: PRODUCTION, sceneId: context.sceneId,
      after: ["another_turn"], command: { kind: "set-prompt-override", shotId: orderedShots(before)[0]!.id, text: "Must not land." }, checkReceiptIds: [receipt.id] }] });
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, input), /not in this turn/);
    assert.equal((await loaded(w.log)).seq, seq);
    assert.deepEqual(scene(w), before);
  });
  it("refuses a created-shot ref that would alias a shot in another production", async () => {
    const w = await setup(), bundle = w.store.getBundle();
    const original = bundle.productions.find(p => p.meta.id === PRODUCTION)!, other = structuredClone(original);
    other.meta.id = "other-production";
    let projected = { ...bundle, productions: [...bundle.productions, other] };
    const before = other.scenes.find(s => s.id === context.sceneId)!;
    const command = { kind: "insert-shot" as const, at: { atStart: true as const }, shot: { title: "Fixed shot", description: "The bell", durationSec: 3 } };
    const otherAfter = sceneCommandCandidate(projected, other.meta.id, before, command);
    projected = { ...projected, productions: projected.productions.map(p => p.meta.id !== other.meta.id ? p : { ...p, scenes: p.scenes.map(s => s.id === before.id ? otherAfter : s) }) };
    const receipt = currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`);
    assert.throws(() => sequenceTurnActions(projected, [
      { kind: "production-scene-command", productionId: PRODUCTION, sceneId: context.sceneId, ref: "insert", command, checkReceiptIds: [receipt.id] },
      { kind: "production-take-generation", productionId: other.meta.id, sceneId: context.sceneId, after: ["insert"], target: { kind: "shot", shotId: "ref:insert" }, mode: "image", checkReceiptIds: [receipt.id] },
    ]), /another production or scene/);
  });
  it("checks a different parent scene again inside the dependent batch's write gate", async () => {
    const w = await setup(), production = w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!;
    const parent = production.scenes.find(s => s.id !== context.sceneId)!, before = structuredClone(scene(w));
    const receipts = [currentReceipt(w.store, "scenes", `${PRODUCTION}:${parent.id}`), currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`)];
    const input = turn(w.conversationId, w.entryContext, { receipts, actions: [
      { kind: "production-scene-command", productionId: PRODUCTION, sceneId: parent.id, ref: "parent", command: { kind: "edit-scene", synopsis: "Reviewed parent" }, checkReceiptIds: [receipts[0]!.id] },
      { kind: "production-scene-command", productionId: PRODUCTION, sceneId: context.sceneId, after: ["parent"], command: { kind: "edit-scene", synopsis: "Must not land" }, checkReceiptIds: [receipts[1]!.id] },
    ] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, input);
    await appendTurn(w.log, input, prepared); await bindAll(w.lifecycle, prepared);
    const cards = (await loaded(w.log)).actions;
    assert.equal((await decide(w.lifecycle, w.log, cards[0]!)).status, "completed");
    const adapter = w.adapters.find(a => a.actionKind === cards[1]!.actionKind)!;
    assert.deepEqual(await adapter.validate(cards[1]!), { ok: true });
    const gateOp = w.store.gateOp.bind(w.store);
    let armed = true;
    w.store.gateOp = async operation => {
      if (armed) {
        armed = false;
        const current = w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!.scenes.find(s => s.id === parent.id)!;
        await applySceneCommand(w.store, { productionId: PRODUCTION, sceneFile: production.sceneFiles[parent.id]!, sceneId: parent.id,
          baseVersion: current.version, command: { kind: "edit-scene", synopsis: "Moved before the child acquired the gate" } });
      }
      return gateOp(operation);
    };
    try { assert.equal((await adapter.execute(cards[1]!)).status, "stale"); }
    finally { w.store.gateOp = gateOp; }
    assert.deepEqual(scene(w), before);
  });
  for (const changedParent of [false, true]) it(`prepares production creation after a scene edit and ${changedParent ? "refuses a moved parent" : "creates only after its approval"}`, async () => {
    const w = await setup(), receipts = [currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`),
      currentReceipt(w.store, "production-metadata"), currentReceipt(w.store, "series")];
    const input = turn(w.conversationId, w.entryContext, { receipts, actions: [
      { kind: "production-scene-command", productionId: PRODUCTION, sceneId: context.sceneId, ref: "parent", command: { kind: "edit-scene", synopsis: "Reviewed parent" }, checkReceiptIds: [receipts[0]!.id] },
      { kind: "production-create", after: ["parent"], production: { title: "After the bell", medium: "video", productionKind: "microdrama" }, checkReceiptIds: [receipts[1]!.id, receipts[2]!.id] },
    ] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, input);
    await appendTurn(w.log, input, prepared); await bindAll(w.lifecycle, prepared);
    const cards = (await loaded(w.log)).actions;
    assert.equal((await decide(w.lifecycle, w.log, cards[1]!)).reason, "dependency-blocked");
    assert.equal((await decide(w.lifecycle, w.log, cards[0]!)).status, "completed");
    if (changedParent) {
      const production = w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!;
      await applySceneCommand(w.store, { productionId: PRODUCTION, sceneFile: production.sceneFiles[context.sceneId]!, sceneId: context.sceneId,
        baseVersion: scene(w).version, command: { kind: "edit-scene", synopsis: "Moved after review" } });
    }
    const result = await decide(w.lifecycle, w.log, cards[1]!);
    assert.equal(result.status, changedParent ? "stale" : "completed");
    assert.equal(w.store.getBundle().productions.some(p => p.meta.id === "after-the-bell"), !changedParent);
  });
  for (const changedParent of [false, true]) it(`quotes a future shot without dispatch and ${changedParent ? "refuses a changed dependency" : "dispatches only after every parent approval"}`, async () => {
    const calls: EnqueueInput[] = [];
    const w = await setup(context, store => ({ getJobs: () => [], getGenerationRouteRows: () => [],
      productionGenerationQuotes: new GenerationQuotes(store, productionGenerationSource(store, {
        manifest: { manifestVersion: 1, generated: "2026-10-04", models: [{ id: "future-image", provider: "fal", capability: "image", displayName: "Future image",
          accepts: { referenceImages: 16, startFrame: false, endFrame: false }, limits: { aspects: ["16:9"] }, pricing: { kind: "perImage", microUsdPerImage: 40_000 } }] },
        settings: async () => null, freeze: input => input,
        sources: { read: async path => ({ hash: `sha256:${createHash("sha256").update(await readFile(join(store.dir, path))).digest("hex").slice(0, 16)}` }), durationSec: async () => 4 },
      }), { enqueue: async input => { calls.push(input); }, jobs: () => [] }),
    }));
    const before = structuredClone(scene(w));
    const { id: _id, number: _number, visualFacts: _facts, ...shot } = orderedShots(before)[0]!;
    const receipts = [currentReceipt(w.store, "scenes", `${PRODUCTION}:${context.sceneId}`), currentReceipt(w.store, "takes", PRODUCTION),
      currentReceipt(w.store, "jobs"), currentReceipt(w.store, "generation-routes")];
    const common = { productionId: PRODUCTION, sceneId: context.sceneId, checkReceiptIds: receipts.map(r => r.id) };
    const input = turn(w.conversationId, context, { receipts, actions: [
      ModelWorldChatActionSchema.parse({ ...common, kind: "production-scene-command", ref: "insert", command: { kind: "insert-shot", at: { atStart: true }, shot: { ...shot, title: "Future shot" } } }),
      ModelWorldChatActionSchema.parse({ ...common, kind: "production-scene-command", ref: "prompt", after: ["insert"], command: { kind: "set-prompt-override", shotId: "ref:insert", text: "A low angle from the floor." } }),
      ModelWorldChatActionSchema.parse({ ...common, kind: "production-take-generation", after: ["prompt"], target: { kind: "shot", shotId: "ref:insert" }, mode: "image", modelId: "future-image" }),
    ] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, input, w.actionDeps);
    await appendTurn(w.log, input, prepared); await bindAll(w.lifecycle, prepared);
    const cards = (await loaded(w.log)).actions;
    assert.equal(cards.length, 3); assert.equal(cards[2]!.shown.body.family, "generation");
    assert.match(JSON.stringify(cards[2]!.shown.body), /A low angle from the floor/);
    assert.equal(calls.length, 0);
    assert.equal((await decide(w.lifecycle, w.log, cards[2]!)).reason, "dependency-blocked");
    assert.equal((await decide(w.lifecycle, w.log, cards[0]!)).status, "completed");
    assert.equal(calls.length, 0);
    assert.equal((await decide(w.lifecycle, w.log, cards[1]!)).status, "completed");
    assert.equal(calls.length, 0);
    if (changedParent) {
      const production = w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!;
      await applySceneCommand(w.store, { productionId: PRODUCTION, sceneId: context.sceneId, sceneFile: production.sceneFiles[context.sceneId]!,
        baseVersion: scene(w).version, command: { kind: "edit-scene", synopsis: "Changed after the dependency completed." } });
      assert.equal((await decide(w.lifecycle, w.log, cards[2]!)).reason, "stale");
      assert.equal(calls.length, 0);
    } else {
      assert.equal((await decide(w.lifecycle, w.log, cards[2]!)).status, "queued");
      const inserted = orderedShots(scene(w)).find(s => !orderedShots(before).some(old => old.id === s.id))!;
      assert.equal(calls.length, 1);
      assert.deepEqual(calls[0]!.target, { kind: "shot", id: inserted.id, coversShots: [inserted.id] });
      assert.deepEqual(scene(w).version, before.version + 2);
    }
  });
});

// Issue 3149: a music video's hook and outro, one card each from one turn. Both cards cited the
// production's scene list beside their own scene, and that list was fenced on every scene's
// contents, so approving the hook staled the outro. Both also add shots, and both had numbered
// them from the same highest shot, so the second card's shots no longer had the numbers it showed.
describe("cards one turn prepares for different scenes (issue 3149)", () => {
  const context = { kind: "production" as const, productionId: PRODUCTION };
  const sceneOf = (w: Awaited<ReturnType<typeof setup>>, id: string) => w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!.scenes.find(s => s.id === id)!;
  async function hookAndOutro(w: Awaited<ReturnType<typeof setup>>) {
    const list = currentReceipt(w.store, "scenes", PRODUCTION);
    const hook = currentReceipt(w.store, "scenes", `${PRODUCTION}:sc_02`), outro = currentReceipt(w.store, "scenes", `${PRODUCTION}:sc_06`);
    const { id: _id, number: _number, visualFacts: _facts, ...shot } = orderedShots(sceneOf(w, "sc_02"))[0]!;
    const last = (sceneId: string) => orderedShots(sceneOf(w, sceneId)).at(-1)!.id;
    const add = (sceneId: string, receipt: WorldChatCheckReceipt, ref: string, after: string, title: string) => ModelWorldChatActionSchema.parse({
      kind: "production-scene-command", productionId: PRODUCTION, sceneId, ref, command: { kind: "insert-shot", at: { after }, shot: { ...shot, title } },
      checkReceiptIds: [list.id, receipt.id] });
    const input = turn(w.conversationId, context, { receipts: [list, hook, outro], actions: [
      ModelWorldChatActionSchema.parse({ kind: "production-scene-command", productionId: PRODUCTION, sceneId: "sc_02",
        command: { kind: "edit-scene", synopsis: "Her hand comes in." }, checkReceiptIds: [list.id, hook.id] }),
      add("sc_02", hook, "palm", last("sc_02"), "Flat palm"), add("sc_02", hook, "shoulders", "ref:palm", "Shoulders"),
      add("sc_06", outro, "rail", last("sc_06"), "The rail"), add("sc_06", outro, "black", "ref:rail", "Black"),
    ] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, input);
    assert.equal(prepared.length, 2, "one card for each scene");
    await appendTurn(w.log, input, prepared); await bindAll(w.lifecycle, prepared);
    const cards = (await loaded(w.log)).actions;
    const plans = prepared.map(item => {
      if (item.payload.kind !== "world-chat-production-scene-command" || !item.payload.scenePlan) throw new Error("wrong action kind");
      return item.payload.scenePlan;
    });
    return { cards, plans };
  }
  for (const outroFirst of [false, true]) it(`approves either card after the other${outroFirst ? ", out of turn order" : ""}`, async () => {
    const w = await setup(context);
    const { cards, plans } = await hookAndOutro(w);
    const added = plans.map(plan => orderedShots(plan.after).filter(shot => !orderedShots(plan.before).some(old => old.id === shot.id)).map(shot => shot.id));
    assert.equal(new Set(added.flat()).size, 4, "the two cards number their new shots apart");
    for (const index of outroFirst ? [1, 0] : [0, 1]) assert.equal((await decide(w.lifecycle, w.log, cards[index]!)).status, "completed");
    assert.deepEqual(sceneOf(w, "sc_02"), plans[0]!.after, "the hook lands as its card showed it");
    assert.deepEqual(sceneOf(w, "sc_06"), plans[1]!.after, "the outro lands as its card showed it");
    const ids = w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!.scenes.flatMap(s => orderedShots(s).map(shot => shot.id));
    assert.equal(new Set(ids).size, ids.length, "no shot number is used twice");
  });
  it("still stales a card when its own scene changes", async () => {
    const w = await setup(context);
    const { cards } = await hookAndOutro(w);
    assert.equal((await decide(w.lifecycle, w.log, cards[0]!)).status, "completed");
    const production = w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!;
    await applySceneCommand(w.store, { productionId: PRODUCTION, sceneId: "sc_06", sceneFile: production.sceneFiles["sc_06"]!,
      baseVersion: sceneOf(w, "sc_06").version, command: { kind: "edit-scene", synopsis: "A later human edit." } });
    const edited = structuredClone(sceneOf(w, "sc_06"));
    assert.equal((await decide(w.lifecycle, w.log, cards[1]!)).status, "stale");
    assert.deepEqual(sceneOf(w, "sc_06"), edited);
  });
  it("still stales a card that read the scene list when the scenes are put in another order", async () => {
    const w = await setup(context);
    // Every scene takes an explicit place first, so the reorder below leaves the outro's own record alone.
    await reorderScenes(w.store, PRODUCTION, ["sc_02", "sc_04", "sc_06"]);
    const { cards } = await hookAndOutro(w);
    const outro = structuredClone(sceneOf(w, "sc_06"));
    await reorderScenes(w.store, PRODUCTION, ["sc_04", "sc_02", "sc_06"]);
    assert.deepEqual(sceneOf(w, "sc_06"), outro);
    const result = await decide(w.lifecycle, w.log, cards[1]!);
    assert.equal(result.status, "stale");
    assert.match((await loaded(w.log)).actions.find(card => card.actionId === cards[1]!.actionId)!.statusDetail ?? "", /scenes changed/);
    assert.deepEqual(sceneOf(w, "sc_06"), outro);
  });
});


describe("production whole cut from chat (SPEC-051 T-7)", () => {
  async function prepare(w: Awaited<ReturnType<typeof setup>>, request: Record<string, unknown>, artifactTarget?: string) {
    const receipts = (["timeline", "scenes", "takes", "artifacts"] as const).map(requirement => currentReceipt(w.store, requirement, requirement === "artifacts" ? artifactTarget : PRODUCTION));
    const action = ModelWorldChatActionSchema.parse({ kind: "production-timeline-operation", productionId: PRODUCTION, request, checkReceiptIds: receipts.map(r => r.id) });
    const one = turn(w.conversationId, w.entryContext, { actions: [action], receipts });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one, w.actionDeps);
    await appendTurn(w.log, one, prepared);
    await bindAll(w.lifecycle, prepared);
    return (await loaded(w.log)).actions.find(a => a.actionId === prepared[0]!.intent.actionId)!;
  }
  const production = (w: Awaited<ReturnType<typeof setup>>) => w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!;
  it("accepts the ordered assembly read only for that production, scene sequence and operation (#3838)", async () => {
    const w = await setup({ kind: "production", productionId: PRODUCTION });
    const sceneIds = production(w).scenes.slice(0, 2).map(scene => scene.id);
    const scope = assemblyTargetId(PRODUCTION, sceneIds);
    const request = { operation: "assemble", sceneIds };
    await assert.rejects(prepare(w, request, assemblyTargetId("another-film", sceneIds)), /scoped inventory|artifacts/);
    await assert.rejects(prepare(w, { ...request, sceneIds: [...sceneIds].reverse() }, scope), /scoped inventory|artifacts/);
    await assert.rejects(prepare(w, { operation: "undo" }, scope), /scoped inventory|artifacts/);
    const card = await prepare(w, request, scope);
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
  });
  it("places one series scene at its episode position on the reviewed card (#3837)", async () => {
    const w = await setup({ kind: "production", productionId: PRODUCTION });
    const [first, second] = production(w).scenes;
    const card = await prepare(w, { operation: "assemble", sceneIds: [first!.id] });
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    const bundle = w.store.getBundle();
    const series = { ...production(w), episodes: [
      { id: "ep_first", order: 1, version: 1, title: "First", scenes: [second!.id] },
      { id: "ep_next", order: 2, version: 1, title: "Next", scenes: [first!.id] },
    ] };
    const store = Object.create(w.store, { getBundle: { value: () => ({ ...bundle, productions: [series] }) } });
    const action = ModelWorldChatActionSchema.parse({ kind: "production-timeline-operation", productionId: PRODUCTION,
      request: { operation: "assemble", sceneIds: [second!.id] }, checkReceiptIds: [currentReceipt(w.store, "timeline", PRODUCTION).id] });
    assert.ok(action.kind === "production-timeline-operation");
    const { commands } = compileProductionTimelineRequest(store, action);
    assert.ok(commands.some(command => command.kind === "ripple" && command.atFrame === 0));
    assert.ok(commands.some(command => command.kind === "place" && command.clip.startFrame === 0));
  });

  it("requires a new chat preview when an episode reorder changes a proposed ripple (#3834)", async () => {
    const w = await setup({ kind: "production", productionId: PRODUCTION });
    const [first, second] = production(w).scenes;
    const card = await prepare(w, { operation: "assemble", sceneIds: [first!.id] });
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    const before = structuredClone(production(w).timeline);
    const pending = await prepare(w, { operation: "assemble", sceneIds: [second!.id] });
    await w.store.commit({ kind: "episode-edit", source: "user", files: [{
      path: `productions/${PRODUCTION}/episodes/first.json`, action: "create", baseHash: null,
      content: JSON.stringify({ id: "ep_first", version: 1, order: 1, title: "First", scenes: [second!.id, first!.id] }),
    }] });
    assert.equal((await decide(w.lifecycle, w.log, pending)).status, "stale");
    assert.deepEqual(production(w).timeline, before);
    const fresh = await prepare(w, { operation: "assemble", sceneIds: [second!.id] });
    const preview = fresh.shown.productionPreview;
    assert.ok(preview?.kind === "timeline");
    const opening = preview.after.tracks[0]!.clips.find(clip => clip.startFrame === 0)!;
    assert.ok(opening.source.kind === "shot" && opening.source.sceneNumber === second!.number);
    assert.equal((await decide(w.lifecycle, w.log, fresh)).status, "completed");
  });

  it("assembles named scenes in supplied order only on approval, shows the strip, and restores them with exact history", async () => {
    const w = await setup({ kind: "production", productionId: PRODUCTION });
    const sceneIds = production(w).scenes.slice(0,2).map(s => s.id).reverse();
    const card = await prepare(w, { operation: "assemble", sceneIds });
    assert.equal(card.actionKind, "world-chat-editor-request");
    const preview = card.shown.productionPreview;
    assert.equal(preview?.kind, "timeline");
    if (preview?.kind !== "timeline") assert.fail("Expected frozen timeline preview");
    assert.ok(preview.after.tracks[0]!.clips.length > 0);
    const request = await readEditorRequestByAction(w.store, PRODUCTION, card.actionId);
    assert.ok(request);
    assert.deepEqual(productionEditorCardPreview(w.store, PRODUCTION, request, "2026-10-05T00:00:00Z"), preview, "the frozen compiler does not depend on projection time");
    assert.equal(w.store.getBundle().meta.schemaVersion, 63);
    await assert.rejects(readWorldMeta(w.store.dir, { supports: 62 }), /newer|version|schema/i);
    assert.equal(production(w).timeline?.status ?? "absent", "absent");
    assert.equal(card.shown.body.family, "command");
    if (card.shown.body.family !== "command") throw new Error("Wrong family");
    assert.ok(card.shown.body.pictureStrip!.length > 0);
    assert.equal((await decide(w.lifecycle,w.log,card)).status, "completed");
    let state = production(w).timeline;
    if (state?.status !== "ready") throw new Error("Missing timeline");
    const shotClips = orderedTrackClips(state.timeline.tracks[0]!).filter(c => c.source.kind === "shot");
    const sceneNumber = production(w).scenes.find(s => s.id === sceneIds[0])!.number;
    assert.ok(shotClips[0]!.source.kind === "shot" && shotClips[0]!.source.sceneNumber === sceneNumber);
    assert.equal(state.timeline.history.undo.length,1);
    assert.deepEqual(state.timeline.tracks, preview.after.tracks, "Approve commits exactly the shown tracks");
    const undo = await prepare(w,{ operation: "undo" });
    assert.match(undo.shown.title,/Undo/);
    const sibling = await createProduction(w.store,{title:"Another film",medium:"video"});
    const artwork = join(w.store.dir,"poster.png");
    await writeFile(artwork,Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHRcAAAAASUVORK5CYII=","base64"));
    assert.ok("artifact" in await fileArtifact(w.store,{sourcePath:artwork,production:sibling}));
    assert.equal(production(w).timeline?.status,"ready");
    await w.log.append({ type: "action.decision-recorded", actionId: undo.actionId, decision: { requestId: ulid(), decision: "approve", actorId: "local-user", expectedConversationSeq: (await loaded(w.log)).seq, expectedStatus: "pending", decidedAt: AT } }, { at: AT });
    const approved = (await loaded(w.log)).actions.find(a => a.actionId === undo.actionId)!;
    await w.adapters.find(a => a.actionKind === undo.actionKind)!.execute(approved);
    await assert.rejects(readFile(join(w.store.dir,".history","world","prepared",undo.actionId+".json")),{code:"ENOENT"});
    await w.lifecycle.recoverConversation(w.conversationId);
    const undone = (await loaded(w.log)).actions.find(a => a.actionId === undo.actionId)!;
    assert.equal(undone.receipt?.kind,"timeline-history"); assert.ok(undone.receipt?.digest);
    const redo = await prepare(w,{ operation: "redo" });
    await retireArtifact(w.store,w.store.getBundle().artifacts.find(art => art.production === sibling)!.id);
    assert.equal((await decide(w.lifecycle,w.log,redo)).status,"completed");
    const stale = await prepare(w,{ operation: "undo" });
    state = production(w).timeline;
    if (state?.status !== "ready") throw new Error("Missing timeline");
    await applyTimelineCommand(w.store,PRODUCTION,{ kind: "commands",commands:[{kind:"set-track",trackId:state.timeline.tracks[0]!.id,name:"Changed"}],baseRevision:state.timeline.revision,sourceFingerprint:storyTimelineFingerprint(production(w)) });
    assert.equal((await decide(w.lifecycle,w.log,stale)).status,"stale");
  });
  it("places, moves, splits and rejoins typed overlays, preserving independently edited audio", async () => {
    const w = await setup({ kind: "production", productionId: PRODUCTION });
    const file = join(w.store.dir,"overlay.mp4"); await writeFile(file,"overlay-video");
    const filed = await fileArtifact(w.store,{sourcePath:file,production:PRODUCTION,mediaProbe:{ durationSec:async()=>2,info:async()=>({durationSec:2,width:64,height:64,hasAudio:true}) }});
    assert.ok("artifact" in filed); if (!("artifact" in filed)) throw new Error("No artifact");
    await applyTimelineCommand(w.store,PRODUCTION,{kind:"commands",commands:[{kind:"add-track",trackId:"tr_overlay",trackKind:"picture",name:"Overlay"}],baseRevision:null,sourceFingerprint:storyTimelineFingerprint(production(w))});
    const fps = productionFrameRate(production(w).meta);
    await assert.rejects(prepare(w,{operation:"overlay-place",artifactId:filed.artifact.id,trackId:"tr_overlay",startFrame:0,sourceInFrames:fps,durationFrames:fps+1}),/beyond the measured video/);
    const place = await prepare(w,{operation:"overlay-place",artifactId:filed.artifact.id,trackId:"tr_overlay",startFrame:0,durationFrames:24});
    assert.equal((await decide(w.lifecycle,w.log,place)).status,"completed");
    const timeline = () => {const state=production(w).timeline;if(state?.status!=="ready")throw new Error("No timeline");return state.timeline;};
    const clip = timeline().tracks.find(t=>t.id==="tr_overlay")!.clips[0]!;
    const moved = await prepare(w,{operation:"overlay-move",clipId:clip.id,startFrame:24});
    assert.equal((await decide(w.lifecycle,w.log,moved)).status,"completed");
    const tracksBeforeSplit = timeline().tracks.map(t=>t.id);
    const split = await prepare(w,{operation:"overlay-split-audio",clipId:clip.id});
    assert.equal((await decide(w.lifecycle,w.log,split)).status,"completed");
    const twin = timeline().tracks.filter(t=>t.kind!=="picture").flatMap(t=>t.clips).find(c=>c.source.kind==="artifact" && c.source.artifactId===filed.artifact.id)!;
    assert.ok(twin); assert.equal(twin.startFrame,24);
    const rejoin = await prepare(w,{operation:"overlay-rejoin-audio",clipId:clip.id,audioClipId:twin.id});
    assert.equal((await decide(w.lifecycle,w.log,rejoin)).status,"completed");
    assert.ok(!timeline().tracks.flatMap(t=>t.clips).some(c=>c.id===twin.id));
    assert.deepEqual(timeline().tracks.map(t=>t.id),tracksBeforeSplit,"Rejoin removes its empty split track");
    assert.equal((await decide(w.lifecycle,w.log,await prepare(w,{operation:"undo"}))).status,"completed");
    assert.ok(timeline().tracks.flatMap(t=>t.clips).some(c=>c.id===twin.id),"Undo restores the audio twin and its track");
    assert.equal((await decide(w.lifecycle,w.log,await prepare(w,{operation:"redo"}))).status,"completed");
    assert.deepEqual(timeline().tracks.map(t=>t.id),tracksBeforeSplit);
    const splitAgain = await prepare(w,{operation:"overlay-split-audio",clipId:clip.id});
    const splitDecision = await decide(w.lifecycle,w.log,splitAgain);
    assert.equal(splitDecision.status,"completed");
    const editedTwin = timeline().tracks.filter(t=>t.kind!=="picture").flatMap(t=>t.clips).find(c=>c.source.kind==="artifact" && c.source.artifactId===filed.artifact.id)!;
    // A twin under a ride on its track is edited sound too: a picture's own sound has no level to ride (SPEC-038 R-83).
    const twinTrack = timeline().tracks.find(t=>t.clips.some(c=>c.id===editedTwin.id))!.id;
    const ride = (value: { startFrame: number; durationFrames: number; db: number; inFrames: number; outFrames: number } | null) => applyTimelineCommand(w.store,PRODUCTION,{kind:"commands",
      commands:[{kind:"sound-ride",trackId:twinTrack,rideId:"rd_over",ride:value}],baseRevision:timeline().revision,sourceFingerprint:storyTimelineFingerprint(production(w))});
    await ride({startFrame:editedTwin.startFrame,durationFrames:editedTwin.durationFrames,db:-3,inFrames:1,outFrames:1});
    await assert.rejects(prepare(w,{operation:"overlay-rejoin-audio",clipId:clip.id,audioClipId:editedTwin.id}),/unchanged audio twin/);
    await ride(null);
    await applyTimelineCommand(w.store,PRODUCTION,{kind:"commands",commands:[{kind:"set-clip-gain",clipId:editedTwin.id,gainDb:-6}],baseRevision:timeline().revision,sourceFingerprint:storyTimelineFingerprint(production(w))});
    await assert.rejects(prepare(w,{operation:"overlay-rejoin-audio",clipId:clip.id,audioClipId:editedTwin.id}),/unchanged audio twin/);
    const remove = await prepare(w,{operation:"overlay-remove",clipId:clip.id});
    assert.equal((await decide(w.lifecycle,w.log,remove)).status,"completed");
    assert.ok(timeline().tracks.flatMap(t=>t.clips).some(c=>c.id===editedTwin.id),"Removing picture preserves separately edited audio");
    const undoRemoval = await prepare(w,{operation:"undo"});
    await retireArtifact(w.store,filed.artifact.id);
    assert.equal((await decide(w.lifecycle,w.log,undoRemoval)).status,"stale","The source of the removed overlay changed");
    await restoreArtifact(w.store,filed.artifact.id);
    const targetTrack = timeline().tracks.find(track => track.clips.some(c => c.id === editedTwin.id))!;
    await applyTimelineCommand(w.store,PRODUCTION,{kind:"commands",commands:[{kind:"set-track",trackId:targetTrack.id,muted:true}],
      baseRevision:timeline().revision,sourceFingerprint:storyTimelineFingerprint(production(w))});
    const unmute = await prepare(w,{operation:"undo"});
    await retireArtifact(w.store,filed.artifact.id);
    assert.equal((await decide(w.lifecycle,w.log,unmute)).status,"stale","Reversing a track mute would restore a changed source");
  });
  it("quotes local speech-to-text without dispatch, freezes bytes, produces cited editable cues and replays once", async () => {
    let calls=0;
    let failure: "none" | "throw" | "empty" = "none";
    const w=await setup({kind:"production",productionId:PRODUCTION},{transcription:{transcribe:async(audio,type)=>{calls++;assert.equal(type,"audio/wav");assert.ok(audio.length);if(failure==="throw")throw new Error("Voxa unavailable");return failure==="empty" ? " " : "Locally spoken words.";}}});
    const file=join(w.store.dir,"dialogue.wav");await writeFile(file,wav(Array(48000).fill(1000)));
    const filed=await fileArtifact(w.store,{sourcePath:file,production:PRODUCTION,mediaProbe:{durationSec:async()=>1,info:async()=>({durationSec:1,hasAudio:true})}});
    if (!("artifact" in filed)) throw new Error("No audio");
    await applyTimelineCommand(w.store,PRODUCTION,{kind:"commands",commands:[{kind:"add-track",trackId:"tr_dialogue",trackKind:"dialogue",name:"Dialogue"},{kind:"place",trackId:"tr_dialogue",clip:{id:"cl_dialogue",startFrame:0,durationFrames:productionFrameRate(production(w).meta),sourceInFrames:0,gainDb:0,role:"dialogue",source:{kind:"artifact",artifactId:filed.artifact.id,label:"Dialogue"}}}],baseRevision:null,sourceFingerprint:storyTimelineFingerprint(production(w))});
    const card=await prepare(w,{operation:"transcribe",trackId:"tr_subtitles_local",language:"en"});
    assert.equal(card.shown.body.family,"generation");
    if (card.shown.body.family!=="generation")throw new Error("Wrong family");
    assert.equal(card.shown.body.estimatedMicroUsd,0); assert.match(card.shown.body.privacy!.join(" "),/local Voxa/); assert.ok(card.shown.body.quoteDigest);
    assert.equal(calls,0,"Preparing a card sends no audio to speech-to-text");
    const quotePath = (id: string) => join(w.store.dir,".history","timeline-transcription","prepared",id+".json");
    await readFile(quotePath(card.actionId));
    const beforeRecognition = production(w).timeline;
    if (beforeRecognition?.status !== "ready") throw new Error("No timeline");
    await applyTimelineCommand(w.store,PRODUCTION,{kind:"commands",commands:[{kind:"add-track",trackId:"tr_unused",trackKind:"picture",name:"Unrelated picture layer"}],
      baseRevision:beforeRecognition.timeline.revision,sourceFingerprint:storyTimelineFingerprint(production(w))});
    await w.log.append({ type: "action.decision-recorded", actionId: card.actionId, decision: { requestId: ulid(), decision: "approve", actorId: "local-user", expectedConversationSeq: (await loaded(w.log)).seq, expectedStatus: "pending", decidedAt: AT } }, { at: AT });
    await w.lifecycle.recoverConversation(w.conversationId);
    assert.equal((await loaded(w.log)).actions.find(a => a.actionId === card.actionId)!.status,"completed");
    assert.equal(calls,1,"Restart resumes the approved local operation");
    await assert.rejects(readFile(quotePath(card.actionId)),{code:"ENOENT"});
    const state=production(w).timeline;if(state?.status!=="ready")throw new Error("No timeline");
    const cue=state.timeline.tracks.find(t=>t.id==="tr_subtitles_local")!.cues![0]!;
    assert.equal(cue.text,"Locally spoken words.");assert.equal(cue.provenance?.kind,"speech-to-text");assert.deepEqual(cue.citation,{kind:"clip",clipId:"cl_dialogue"});
    assert.equal(w.store.getBundle().meta.schemaVersion, SUBTITLE_TIMING_SCHEMA_VERSION);
    await decide(w.lifecycle,w.log,card);assert.equal(calls,1);
    const denied=await prepare(w,{operation:"transcribe",trackId:"tr_denied_subtitles",language:"en"});
    await readFile(quotePath(denied.actionId));
    assert.equal((await decide(w.lifecycle,w.log,denied,"deny")).status,"denied");
    await assert.rejects(readFile(quotePath(denied.actionId)),{code:"ENOENT"});
    failure="throw";
    const failed=await prepare(w,{operation:"transcribe",trackId:"tr_failed_subtitles",language:"en"});
    await w.log.append({type:"action.decision-recorded",actionId:failed.actionId,decision:{requestId:ulid(),decision:"approve",actorId:"local-user",expectedConversationSeq:(await loaded(w.log)).seq,expectedStatus:"pending",decidedAt:AT}},{at:AT});
    const approved=(await loaded(w.log)).actions.find(a=>a.actionId===failed.actionId)!;
    await assert.rejects(w.adapters.find(a=>a.actionKind===failed.actionKind)!.execute(approved),/Voxa unavailable/);
    const preparationPath=join(w.store.dir,".history","world","prepared",failed.actionId+".json");
    await readFile(preparationPath);await readFile(quotePath(failed.actionId));
    assert.equal((await loaded(w.log)).actions.find(a=>a.actionId===failed.actionId)!.status,"approved","An uncertain outcome retains its preparation");
    await w.log.append({type:"action.status-changed",actionId:failed.actionId,expectedStatus:"approved",status:"failed",detail:"Voxa unavailable"},{at:AT});
    await w.lifecycle.recoverConversation(w.conversationId);
    await assert.rejects(readFile(preparationPath),{code:"ENOENT"});await assert.rejects(readFile(quotePath(failed.actionId)),{code:"ENOENT"});
    assert.equal(calls,2,"Recovery cleans up durable failures without retrying speech work");
    failure="empty";
    const empty=await prepare(w,{operation:"transcribe",trackId:"tr_empty_subtitles",language:"en"});
    assert.equal((await decide(w.lifecycle,w.log,empty)).status,"failed");
    await assert.rejects(readFile(quotePath(empty.actionId)),{code:"ENOENT"});
    await assert.rejects(readFile(join(w.store.dir,".history","world","prepared",empty.actionId+".json")),{code:"ENOENT"});
    failure="none";
    const changed=await prepare(w,{operation:"transcribe",trackId:"tr_other_subtitles",language:"en"});
    await writeFile(join(w.store.dir,"artifacts",filed.artifact.file),wav(Array(48000).fill(2000)));
    assert.equal((await decide(w.lifecycle,w.log,changed)).status,"stale"); assert.equal(calls,3,"Changed bytes are refused before STT");
    await assert.rejects(readFile(quotePath(changed.actionId)),{code:"ENOENT"});
    const offlineAction = ModelWorldChatActionSchema.parse({kind:"production-timeline-operation",productionId:PRODUCTION,request:{operation:"transcribe",trackId:"tr_subtitles",language:"en"},checkReceiptIds:[newId("check")]});
    if (offlineAction.kind !== "production-timeline-operation") throw new Error("Wrong action");
    const offline={kind:"world-chat-production-timeline-transcribe" as const, worldId:w.store.worldId,action:offlineAction,frozenHash:freezeProductionTimeline(w.store,offlineAction)};
    await assert.rejects(productionTimelineBody(w.store,offline as Parameters<typeof productionTimelineBody>[1],{},newId("act")),/unavailable/);
  });
});


describe("chapter review delegation", () => {
  it("starts the coordinator review only after approval and reuses the action identity", async () => {
    const calls: string[][] = [];
    const deps: WorldChatActionAdapterDeps = { reviewChapter: async (...args) => { calls.push(args); return { id: "review-result", summary: "Review completed with one advisory finding." }; } };
    const w = await setup({ kind: "world" }, deps);
    const receipts = [currentReceipt(w.store, "chapters", "the-ledger-of-nights")];
    const one = turn(w.conversationId, w.entryContext, { actions: [ModelWorldChatActionSchema.parse({ kind: "chapter-review", productionId: "the-ledger-of-nights", chapterId: "neap", checkReceiptIds: receipts.map(r => r.id) })], receipts });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one, deps);
    await appendTurn(w.log, one, prepared); await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions.find(c => c.actionId === prepared[0]!.intent.actionId)!;
    assert.equal(calls.length, 0);
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    assert.deepEqual(calls, [["the-ledger-of-nights", "neap", card.actionId]]);
    await decide(w.lifecycle, w.log, card); assert.equal(calls.length, 1);
  });
});

describe("Arke says who speaks a chapter's lines (issue 3233)", () => {
  const context = { kind: "production" as const, productionId: "the-ledger-of-nights" };
  const SPAN = "kept in a hand that changes every generation";
  async function pinCard(pins: readonly unknown[]) {
    const w = await setup(context, (store) => ({ setVoicePins: async (productionId, chapterId, list) => setVoicePins(store, productionId, chapterId, list) }));
    await castLines(w.store, context.productionId, "neap", async () => ({ lines: [{ speaker: "maren-kest", quote: SPAN }] }));
    const leases = new QueryLeaseRegistry(() => w.store.worldId);
    const lease = leases.mint({ worldId: w.store.worldId, conversationId: w.conversationId, runId: newId("run"), allowedAttachmentIds: [] });
    const retrieval = new WorldChatRetrieval({ leases, getBundle: () => w.store.getBundle(), getIndex: () => null,
      attachments: new WorldChatAttachmentStore(w.store.dir), findAttachment: async () => null,
      getChapterBody: async (productionId, file) => (await openChapter(w.store, productionId, file)).body });
    let chapter = await retrieval.call(lease.token, "get_chapter", { productionId: context.productionId, chapterId: "neap" });
    while (chapter.receipt.nextCursor) chapter = await retrieval.call(lease.token, "get_chapter", { productionId: context.productionId, chapterId: "neap", cursor: chapter.receipt.nextCursor });
    const receipts = [chapter.receipt, currentReceipt(w.store, "sheets")];
    // The model's own output, as a turn result carries it.
    const action = ModelWorldChatActionSchema.parse({ kind: "production-voice-pins", productionId: context.productionId, chapterId: "neap", pins, checkReceiptIds: receipts.map((r) => r.id) });
    const one = turn(w.conversationId, context, { receipts, actions: [action] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one, w.actionDeps);
    await appendTurn(w.log, one, prepared); await bindAll(w.lifecycle, prepared);
    return { ...w, card: (await loaded(w.log)).actions.find((c) => c.actionId === prepared[0]!.intent.actionId)! };
  }

  it("prepares one card for the chapter's pins, and its approval writes them in order", async () => {
    const w = await pinCard([
      { paragraph: 0, occurrence: 0, quote: SPAN, narration: true },
      { paragraph: 4, occurrence: 0, quote: "Maren reads that twice.", speaker: "Maren Kest", sheet: "maren-kest" },
    ]);
    assert.equal(w.card.shown.title, "Set who speaks 2 lines in Neap");
    assert.equal(w.card.shown.body.family, "command");
    if (w.card.shown.body.family !== "command") throw new Error("Expected a command card");
    assert.deepEqual(w.card.shown.body.commands.map((line) => line.label), [`Narration: ${SPAN}`, "Maren Kest: Maren reads that twice."]);
    assert.equal(await readVoices(w.store, context.productionId, "01-neap").then((record) => record !== null && record !== "unreadable" ? record.pins : null), undefined, "nothing is written before approval");
    assert.equal((await decide(w.lifecycle, w.log, w.card)).status, "completed");
    const record = await readVoices(w.store, context.productionId, "01-neap");
    assert.ok(record !== null && record !== "unreadable");
    assert.deepEqual(record.pins, [
      { paragraph: 0, occurrence: 0, quote: SPAN, narration: true },
      { paragraph: 4, occurrence: 0, quote: "Maren reads that twice.", speaker: "Maren Kest", sheet: "maren-kest" },
    ]);
  });

  it("stops at the first correction refused, and says how many stand", async () => {
    const w = await pinCard([
      { paragraph: 0, occurrence: 0, quote: SPAN, narration: true },
      { paragraph: 1, occurrence: 0, quote: "words the chapter does not hold", narration: true },
      { paragraph: 4, occurrence: 0, quote: "Maren reads that twice.", speaker: "Maren Kest", sheet: "maren-kest" },
    ]);
    assert.equal((await decide(w.lifecycle, w.log, w.card)).status, "failed");
    const settled = (await loaded(w.log)).actions.find((c) => c.actionId === w.card.actionId)!;
    assert.equal(settled.statusDetail, "1 of 3 corrections written; the next was refused: those words are not there.");
    const record = await readVoices(w.store, context.productionId, "01-neap");
    assert.ok(record !== null && record !== "unreadable");
    assert.deepEqual(record.pins, [{ paragraph: 0, occurrence: 0, quote: SPAN, narration: true }]);
  });
});

describe("Arke's episode scripts reach the score or say why (issue 1883)", () => {
  it("refuses a draft before the turn completes, and says beside the reply why one was refused after", async () => {
    const w = await setup();
    const id = await createProduction(w.store, { title: "Low Water", medium: "story", productionKind: "audio-drama" });
    const receipts = [currentReceipt(w.store, "production-metadata", id)];
    const draft = (baseHash: string | null, place: string) => ModelWorldChatActionSchema.parse({
      kind: "production-episode-script", productionId: id, episode: 1, baseHash, blocks: [{ kind: "heading", place }], checkReceiptIds: receipts.map((receipt) => receipt.id),
    });
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, w.entryContext, { receipts, actions: [draft("sha256:guessed", "The quay")] })),
      /Episode 1 has no script yet\. Write it with baseHash null/, "a guessed hash for a new episode is told what to send");
    const one = turn(w.conversationId, w.entryContext, { receipts, actions: [draft(null, "The quay")] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    await appendTurn(w.log, one, prepared);
    // Another draft lands first: staging refuses this one, and says so where the reply is.
    await stageWorldChatProductionAuthoredAction(w.store, w.gate, { actionId: newId("act"), conversationId: w.conversationId },
      { kind: "world-chat-production-episode-script", worldId: w.store.worldId, action: { ...draft(null, "Elsewhere"), kind: "production-episode-script" } as never });
    await assert.rejects(bindAll(w.lifecycle, prepared), /is waiting/);
    const view = await loaded(w.log);
    const reply = view.messages.find((message) => message.role === "studio")!;
    assert.match(view.notPrepared[reply.id]?.[0] ?? "", /^Episode 1 script: A draft of episode 1's script is waiting/);
  });

  it("shows a drafted script on its card as a radio script, not as JSON (issue 1888)", async () => {
    const w = await setup();
    const id = await createProduction(w.store, { title: "Low Water", medium: "story", productionKind: "audio-drama" });
    const receipts = [currentReceipt(w.store, "production-metadata", id)];
    const one = turn(w.conversationId, w.entryContext, { receipts, actions: [ModelWorldChatActionSchema.parse({
      kind: "production-episode-script", productionId: id, episode: 1, baseHash: null,
      blocks: [{ kind: "heading", place: "The quay" }, { kind: "narration", words: "The tide was out." }], checkReceiptIds: receipts.map((receipt) => receipt.id),
    })] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    await appendTurn(w.log, one, prepared); await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions.find((candidate) => candidate.actionId === prepared[0]!.intent.actionId)!;
    const body = card.shown.body as { family: string; fields: Array<{ label: string; before: string | null; after: string | null }> };
    assert.equal(body.family, "authored-diff");
    assert.ok(body.fields.some((field) => field.label === "Episode 1 script: Script" && field.after === "SCENE · The quay\nNARRATOR: The tide was out."), JSON.stringify(body.fields));
    assert.ok(body.fields.every((field) => !(field.after ?? "").includes('"kind"')), "never the blocks as JSON");
  });
});

describe("a music track from World Chat (SPEC-060 R-9 – R-13)", () => {
  const BELLS = "ar_01J8G0000000000000000000R1";
  async function album(w: Awaited<ReturnType<typeof setup>>) {
    const id = await createProduction(w.store, { title: "Songs of the Drowned Quarter", medium: "music", productionKind: "album" });
    await addMusicTrack(w.store, id, BELLS);
    await addMusicTrack(w.store, id, BELLS);
    return id;
  }

  it("edits a track and sets the album's sequence only once each card is approved", async () => {
    const w = await setup();
    const id = await album(w);
    const receipt = currentReceipt(w.store, "production-metadata", id);
    const baseHash = musicRecordFence((await readMusicRecord(w.store, id)).record);
    const one = turn(w.conversationId, w.entryContext, {
      receipts: [receipt],
      actions: [
        ModelWorldChatActionSchema.parse({ kind: "music-track-edit", productionId: id, trackId: "harbour-bells", trim: { startMs: 0, endMs: 2000 }, fadeInMs: 500, fadeOutMs: 0,
          sections: [{ label: "Chorus", atMs: 1000 }, { label: "Verse", atMs: 0 }], baseHash, checkReceiptIds: [receipt.id] }),
      ],
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    await appendTurn(w.log, one, prepared);
    await bindAll(w.lifecycle, prepared);
    const before = (await readMusicRecord(w.store, id)).record;
    assert.equal(before.tracks[0]!.trim, undefined, "nothing changes before approval");
    const [edit] = (await loaded(w.log)).actions;
    assert.equal(edit!.shown.title, "Edit Harbour bells");
    assert.equal(edit!.shown.body.family, "command");
    if (edit!.shown.body.family === "command") assert.deepEqual(edit!.shown.body.commands.map((command) => command.label), ["Trim 0:00 – 0:02", "Fade in 0.5 s · fade out 0 s", "Chorus at 0:01", "Verse at 0:00"]);
    assert.equal((await decide(w.lifecycle, w.log, edit!)).status, "completed");
    // The sequence is read against the album as the edit left it.
    const next = currentReceipt(w.store, "production-metadata", id);
    const two = turn(w.conversationId, w.entryContext, { receipts: [next], actions: [ModelWorldChatActionSchema.parse({ kind: "music-sequence-set", productionId: id, loudness: -16,
      joins: [{ trackId: "harbour-bells", next: { crossfadeMs: 1000 } }, { trackId: "harbour-bells-2", next: { gapMs: 2000 } }], baseHash: musicRecordFence((await readMusicRecord(w.store, id)).record), checkReceiptIds: [next.id] })] });
    const preparedTwo = prepareWorldChatActions(w.store, w.lifecycle, two);
    await appendTurn(w.log, two, preparedTwo);
    await bindAll(w.lifecycle, preparedTwo);
    const sequence = (await loaded(w.log)).actions.find((action) => action.shown.title === "Set the album's sequence")!;
    assert.equal((await decide(w.lifecycle, w.log, sequence)).status, "completed");
    const after = (await readMusicRecord(w.store, id)).record;
    assert.deepEqual([after.tracks[0]!.trim, after.tracks[0]!.fadeInMs, after.tracks[0]!.sections], [{ startMs: 0, endMs: 2000 }, 500, [{ label: "Verse", atMs: 0 }, { label: "Chorus", atMs: 1000 }]]);
    assert.deepEqual([after.loudness, after.tracks[0]!.next, after.tracks[1]!.next], [-16, { crossfadeMs: 1000 }, undefined], "the last track joins nothing");
  });

  it("makes a track's takes in the album's own session, as music for that track", async () => {
    const w = await setup({ kind: "world" }, { getGenerationRouteRows: () => [], getJobs: () => [] });
    const id = await album(w);
    const session = await ensureMusicSession(w.store, id, AT);
    const reads = [currentReceipt(w.store, "jobs"), currentReceipt(w.store, "generation-routes"), currentReceipt(w.store, "bench", session)];
    const generation = (extra: Record<string, unknown>) => ModelWorldChatActionSchema.parse({
      kind: "bench-generation", musicTrack: { productionId: id, trackId: "harbour-bells-2" },
      composer: { mode: "music", provider: "elevenlabs", model: "music_v1", params: { kind: "music", lyrics: "[verse]\nRing them low", count: 2, lengthSec: 180 }, brief: "Slow sea shanty" },
      checkReceiptIds: reads.map((receipt) => receipt.id), ...extra,
    });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, w.entryContext, { receipts: reads, actions: [generation({ sessionId: `sess_${ulid()}` })] }), w.actionDeps);
    const payload = prepared[0]!.payload as { action: { productionId?: string; sessionId?: string } };
    assert.deepEqual([payload.action.productionId, payload.action.sessionId], [id, session], "the album's session, whatever session the chat named");
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, w.entryContext, { receipts: reads,
      actions: [generation({ musicTrack: { productionId: id, trackId: "gone" } })] }), w.actionDeps), /no longer on the album/);
  });

  it("chooses a finished take through the host's Choose, and only one of the album's", async () => {
    const chosen: string[][] = [];
    const w = await setup({ kind: "world" }, { chooseMusicTake: async (...args) => { chosen.push(args); } });
    const id = await album(w);
    const session = await ensureMusicSession(w.store, id, AT);
    const reads = [currentReceipt(w.store, "production-metadata", id), currentReceipt(w.store, "bench", session)];
    const take = `tk_${ulid()}`;
    const one = turn(w.conversationId, w.entryContext, { receipts: reads, actions: [ModelWorldChatActionSchema.parse({
      kind: "music-track-choose", productionId: id, trackId: "harbour-bells", sessionId: session, takeId: take, baseHash: musicRecordFence((await readMusicRecord(w.store, id)).record), checkReceiptIds: reads.map((receipt) => receipt.id),
    })] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    await appendTurn(w.log, one, prepared);
    await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions[0]!;
    assert.equal(card.shown.title, "Choose a take for Harbour bells");
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    assert.deepEqual(chosen.map((call) => call.slice(0, 4)), [[id, "harbour-bells", session, take]]);
  });

  it("goes stale rather than write over an edit made after it was read (codex on PR 2191)", async () => {
    const w = await setup();
    const id = await album(w);
    const receipt = currentReceipt(w.store, "production-metadata", id);
    const baseHash = musicRecordFence((await readMusicRecord(w.store, id)).record);
    const one = turn(w.conversationId, w.entryContext, { receipts: [receipt], actions: [ModelWorldChatActionSchema.parse({
      kind: "music-track-edit", productionId: id, trackId: "harbour-bells", trim: null, fadeInMs: 0, fadeOutMs: 0, sections: [], baseHash, checkReceiptIds: [receipt.id],
    })] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    await appendTurn(w.log, one, prepared);
    await bindAll(w.lifecycle, prepared);
    // The author marks a section on the page while the card waits.
    await editMusicTrack(w.store, id, "harbour-bells", { trim: null, fadeInMs: 0, fadeOutMs: 0, sections: [{ label: "Verse", atMs: 0 }] });
    const result = await decide(w.lifecycle, w.log, (await loaded(w.log)).actions[0]!);
    assert.notEqual(result.status, "completed");
    assert.deepEqual((await readMusicRecord(w.store, id)).record.tracks[0]!.sections, [{ label: "Verse", atMs: 0 }], "the newer edit stands");
    // A card read against the old album is refused as it is prepared, too.
    const late = currentReceipt(w.store, "production-metadata", id);
    const two = turn(w.conversationId, w.entryContext, { receipts: [late], actions: [ModelWorldChatActionSchema.parse({ kind: "music-sequence-set", productionId: id, loudness: -14, joins: [], baseHash, checkReceiptIds: [late.id] })] });
    const preparedTwo = prepareWorldChatActions(w.store, w.lifecycle, two);
    await appendTurn(w.log, two, preparedTwo);
    await assert.rejects(bindAll(w.lifecycle, preparedTwo), /could not prepare this action/);
  });
});

describe("a graphic novel's cards (turn 270)", () => {
  async function comicBook(deps: WorldChatActionAdapterDeps = {}) {
    const w = await setup({ kind: "world" }, deps);
    const productionId = await createProduction(w.store, { title: "Low Water, drawn", medium: "story", productionKind: "graphic-novel" });
    const chapter = await createChapter(w.store, productionId, { title: "The tide", order: 1 });
    const page = { id: ulid(), layout: "splash" as const, status: "ready" as const, panels: [{ id: ulid(), description: "Maren.", characters: [], lettering: [] }] };
    await saveComicScript(w.store, productionId, { chapter, pages: [page], baseHash: null });
    return { ...w, productionId, chapter, page };
  }
  const offer = async (w: Awaited<ReturnType<typeof comicBook>>, actions: Array<Record<string, unknown>>) => {
    const receipts = [currentReceipt(w.store, "production-metadata", w.productionId)];
    const checked = actions.map((action) => ModelWorldChatActionSchema.parse({ ...action, productionId: w.productionId, checkReceiptIds: receipts.map((receipt) => receipt.id) }));
    const one = turn(w.conversationId, { kind: "world" }, { receipts, actions: checked });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one, w.actionDeps);
    await appendTurn(w.log, one, prepared);
    await bindAll(w.lifecycle, prepared);
    return (await loaded(w.log)).actions;
  };
  const ready = { ok: true as const, pages: ["p"], panels: 13, lines: 19, redraws: 6, baseMicroUsd: 2_860_000, capMicroUsd: 4_180_000, unitMicroUsd: 220_000, missing: ["Old Tam"], briefs: "b1", provider: "openai", modelName: "GPT Image 2", costLabel: "Up to $4.18" };
  const host = (over: Partial<NonNullable<WorldChatActionAdapterDeps["comicMake"]>> = {}): NonNullable<WorldChatActionAdapterDeps["comicMake"]> => ({
    quote: async () => ready, start: async () => ({ status: "running", detail: "Arke is making the pages." }), running: () => true, exportBook: async () => [{ file: "exports/book.cbz" }], ...over,
  });

  it("prices a chapter on one card, with the most it can cost as its limit", async () => {
    const w = await comicBook({ comicMake: host() });
    const [card] = await offer(w, [{ kind: "production-comic-make", target: { kind: "chapter", chapter: w.chapter } }]);
    assert.equal(card!.shown.title, "Make chapter 1");
    const body = card!.shown.body;
    assert.equal(body.family, "generation");
    if (body.family !== "generation") return;
    assert.equal(body.enforceableCapMicroUsd, 4_180_000);
    assert.equal(body.cost, "Up to $4.18");
    assert.deepEqual(body.deterministicInputs, ["p", "briefs:b1"]);
    assert.deepEqual(card!.shown.ripples, ["No picture of Old Tam"]);
    assert.equal((await decide(w.lifecycle, w.log, card!)).status, "running");
  });

  it("will not spend on a brief changed since the card was priced", async () => {
    let briefs = "b1";
    const w = await comicBook({ comicMake: host({ quote: async () => ({ ...ready, briefs }) }) });
    const [card] = await offer(w, [{ kind: "production-comic-make", target: { kind: "chapter", chapter: w.chapter } }]);
    briefs = "b2";
    assert.notEqual((await decide(w.lifecycle, w.log, card!)).status, "running");
  });

  it("does not fence a redraw on the brief the card it waits on will change", async () => {
    let briefs = "b1";
    const w = await comicBook({ comicMake: host({ quote: async () => ({ ...ready, briefs }) }) });
    const [mode, make] = await offer(w, [{ kind: "production-comic-mode", ref: "first", mode: "overlay" }, { kind: "production-comic-make", after: ["first"], target: { kind: "page", page: w.page.id } }]);
    assert.equal((await decide(w.lifecycle, w.log, mode!)).status, "completed");
    briefs = "b2";
    assert.equal((await decide(w.lifecycle, w.log, make!)).status, "running");
  });

  it("will not start a card the book refuses", async () => {
    const w = await comicBook({ comicMake: host({ quote: async () => ({ ok: false, reason: "This book is Whole page. Arke makes Panel by panel books." }) }) });
    const [card] = await offer(w, [{ kind: "production-comic-make", target: { kind: "chapter", chapter: w.chapter } }]);
    assert.notEqual((await decide(w.lifecycle, w.log, card!)).status, "running");
    assert.match(card!.blockedReason ?? "", /Whole page/);
  });

  it("sets Mode on a card, and a sibling Make card stays ready to approve", async () => {
    const seen: boolean[] = [];
    const w = await comicBook({ comicMake: host({ quote: async (_id, _target, options) => { seen.push(options.afterModeCard); return ready; } }) });
    const [mode, make] = await offer(w, [{ kind: "production-comic-mode", ref: "mode", mode: "overlay" }, { kind: "production-comic-make", after: ["mode"], target: { kind: "page", page: w.page.id } }]);
    assert.equal(seen[0], true, "priced for the book as the Mode card it waits on will leave it");
    assert.equal(mode!.shown.title, "Use Panel by panel");
    assert.equal((await decide(w.lifecycle, w.log, mode!)).status, "completed");
    assert.equal(w.store.getBundle().productions.find((candidate) => candidate.meta.id === w.productionId)!.comic!.mode, "overlay");
    assert.equal((await decide(w.lifecycle, w.log, make!)).status, "running");
  });

  it("exports only accepted pages", async () => {
    const w = await comicBook({ comicMake: host() });
    const [card] = await offer(w, [{ kind: "production-comic-export", chapter: w.chapter, formats: ["cbz"] }]);
    assert.equal(card!.shown.title, "Export chapter 1");
    assert.match(card!.blockedReason ?? "", /no accepted take/);
    assert.notEqual((await decide(w.lifecycle, w.log, card!)).status, "completed");
  });
});

describe("Arke sets a production's song (issue 3081)", () => {
  const context = { kind: "production" as const, productionId: PRODUCTION };
  const spineRead = (store: WorldStore): WorldChatCheckReceipt => ({
    ...currentReceipt(store, "spine", PRODUCTION),
    observedRevisionOrDigest: spineFence(store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION), store.getBundle().artifacts),
  });
  async function songWorld() {
    const w = await setup(context);
    const source = join(w.store.dir, "why-you-do-me-like-that.mp3");
    await writeFile(source, "song fixture");
    const filed = await fileArtifact(w.store, { sourcePath: source, production: PRODUCTION,
      mediaProbe: { async durationSec() { return 227.64; }, async info() { return { durationSec: 227.64, hasAudio: true }; } } });
    assert.ok(filed.outcome === "filed");
    return { ...w, song: filed.artifact.id };
  }
  async function offer(w: Awaited<ReturnType<typeof songWorld>>, baseRevision: number | null) {
    const read = spineRead(w.store);
    const oneTurn = turn(w.conversationId, context, { receipts: [read], actions: [{ kind: "audio-spine-command", productionId: PRODUCTION,
      baseRevision, command: { kind: "create", trackArtifactId: w.song }, checkReceiptIds: [read.id] }] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    return prepared;
  }

  it("says why a spine created at a revision is refused, in the authority's words", async () => {
    const w = await songWorld();
    // Not "The action authority could not prepare this action": that sentence was all Arke and
    // the person saw, twice, while the reason sat in the conversation record.
    await assert.rejects(bindAll(w.lifecycle, await offer(w, 1)), /creating an audio spine needs baseRevision null/);
    const view = await loaded(w.log);
    assert.ok(Object.values(view.notPrepared ?? {}).flat().includes("Audio spine: creating an audio spine needs baseRevision null"));
    assert.equal(w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!.spine, null);

    await bindAll(w.lifecycle, await offer(w, null));
    const card = (await loaded(w.log)).actions.at(-1)!;
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "completed");
    assert.equal(w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!.spine?.trackArtifactId, w.song);
  });

  // The card that deleted a pinned scene's shots said only "The authority failed while executing
  // the approved action", and Arke, asked why, guessed a wrong cause and prepared it again (issue 3135).
  it("says on the failed card which shot is pinned, and tells Arke the same, when a deletion is refused after approval", async () => {
    const w = await songWorld();
    const production = () => w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
    const scene = production().scenes.find((candidate) => orderedShots(candidate).length >= 2)!;
    const shot = orderedShots(scene)[0]!;
    await applyProductionSpineCommand(w.store, { productionId: PRODUCTION, baseRevision: null, command: { kind: "create", trackArtifactId: w.song } }, { source: "test" });
    const receipt = currentReceipt(w.store, "scenes", `${PRODUCTION}:${scene.id}`);
    const oneTurn = turn(w.conversationId, context, { receipts: [receipt], actions: [{ kind: "production-scene-command", productionId: PRODUCTION,
      sceneId: scene.id, command: { kind: "delete-shot", shotId: shot.id }, checkReceiptIds: [receipt.id] }] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    // Pinned after the card was prepared, so only the authority, at approval, is placed to refuse.
    await applyProductionSpineCommand(w.store, { productionId: PRODUCTION, baseRevision: 1,
      command: { kind: "set-anchor", shotId: shot.id, anchor: { startSec: 0, endSec: 4, clipAudio: { mode: "mute" } } } }, { source: "test" });

    assert.equal((await decide(w.lifecycle, w.log, (await loaded(w.log)).actions[0]!)).status, "failed");

    const failed = (await loaded(w.log)).actions[0]!;
    assert.equal(failed.statusDetail, `Shot ${shot.number} is anchored to the track — move or clear the anchor first.`);
    const outcomes = assembleContext({ candidates: [], messages: [], tombstones: [], currentUserMessage: "Why did that fail?", currentUserMessageId: newId("msg"), actions: [failed] }).actionReceipts;
    assert.equal((JSON.parse(outcomes) as { reason?: string }).reason, failed.statusDetail);
    assert.ok(orderedShots(production().scenes.find((candidate) => candidate.id === scene.id)!).some((candidate) => candidate.id === shot.id), "the shot is still there");
  });

  // A scene's four shots were pinned to the song. The card that deleted them was prepared and
  // approved, and only then refused: nothing that blocks a deletion was looked at before the write
  // (issue 3136). Removing them then took five cards: an unpin for each shot, and the deletion.
  describe("deleting pinned shots (issue 3136)", () => {
    const production = (w: Awaited<ReturnType<typeof songWorld>>) => w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
    const ANCHORED = (number: number) => `shot ${number} is anchored to the track — move or clear the anchor first`;
    /** The song, and the first two shots of a scene pinned to it: the spine is left at revision 3. */
    async function pinnedScene(w: Awaited<ReturnType<typeof songWorld>>, pin = true) {
      const scene = production(w).scenes.find((candidate) => orderedShots(candidate).length >= 3)!;
      const shots = orderedShots(scene).slice(0, 2);
      await applyProductionSpineCommand(w.store, { productionId: PRODUCTION, baseRevision: null, command: { kind: "create", trackArtifactId: w.song } }, { source: "test" });
      if (pin) await pinShots(w, shots, 1);
      return { scene, shots };
    }
    async function pinShots(w: Awaited<ReturnType<typeof songWorld>>, shots: readonly { id: string }[], baseRevision: number) {
      for (const [index, shot] of shots.entries()) {
        await applyProductionSpineCommand(w.store, { productionId: PRODUCTION, baseRevision: baseRevision + index,
          command: { kind: "set-anchor", shotId: shot.id, anchor: { startSec: index * 4, endSec: index * 4 + 4, clipAudio: { mode: "mute" } } } }, { source: "test" });
      }
    }
    const sceneRead = (w: Awaited<ReturnType<typeof songWorld>>, sceneId: string) => currentReceipt(w.store, "scenes", `${PRODUCTION}:${sceneId}`);
    const deletion = (sceneId: string, shots: readonly { id: string }[], receipt: WorldChatCheckReceipt, extra: Record<string, unknown> = {}) => ModelWorldChatActionSchema.parse({
      kind: "production-scene-command", productionId: PRODUCTION, sceneId, commands: shots.map((shot) => ({ kind: "delete-shot", shotId: shot.id })), checkReceiptIds: [receipt.id], ...extra });

    it("refuses to prepare the deletion, naming each pinned shot by the number the person sees", async () => {
      const w = await songWorld();
      const { scene, shots } = await pinnedScene(w);
      const receipt = sceneRead(w, scene.id);
      let refused: unknown;
      assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, context, { receipts: [receipt], actions: [deletion(scene.id, shots, receipt)] })),
        (error) => { refused = error; return error instanceof SceneCommandRefused; });
      // Not "shot 1" twice: the dry run renumbers after each deletion, and the person sees the scene as it is.
      assert.deepEqual((refused as SceneCommandRefused).reasons, shots.map((shot) => ANCHORED(shot.number)));
      // The words Arke is handed in the turn that offered the card, while it can still unpin first.
      const told = preparationProblem(refused).safeMessage;
      for (const shot of shots) assert.ok(told.includes(ANCHORED(shot.number)), told);
      assert.equal((await loaded(w.log)).actions.length, 0);
    });

    it("does not bind a deletion whose shot was pinned after the dry run, and says why under the reply", async () => {
      const w = await songWorld();
      const { scene, shots } = await pinnedScene(w, false);
      const receipt = sceneRead(w, scene.id);
      const oneTurn = turn(w.conversationId, context, { receipts: [receipt], actions: [deletion(scene.id, shots, receipt)] });
      const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
      await appendTurn(w.log, oneTurn, prepared);
      await pinShots(w, shots.slice(0, 1), 1);

      await assert.rejects(bindAll(w.lifecycle, prepared), new RegExp(`^ConversationActionPreparationError: Shot ${shots[0]!.number} is anchored to the track — move or clear the anchor first\\.$`));

      const view = await loaded(w.log);
      assert.equal(view.actions.length, 0, "no card is offered");
      assert.ok(Object.values(view.notPrepared ?? {}).flat().some((line) => line.endsWith(`Shot ${shots[0]!.number} is anchored to the track — move or clear the anchor first.`)));
      assert.equal(orderedShots(production(w).scenes.find((candidate) => candidate.id === scene.id)!).length, orderedShots(scene).length);
    });

    it("prepares an unpin of every shot and the deletion after it in one turn, and both land in order", async () => {
      const w = await songWorld();
      const { scene, shots } = await pinnedScene(w);
      const spine = spineRead(w.store), scenes = sceneRead(w, scene.id);
      const oneTurn = turn(w.conversationId, context, { receipts: [spine, scenes], actions: [
        ModelWorldChatActionSchema.parse({ kind: "audio-spine-command", productionId: PRODUCTION, ref: "unpin", baseRevision: 3,
          command: { kind: "delete-anchors", shotIds: shots.map((shot) => shot.id) }, checkReceiptIds: [spine.id] }),
        deletion(scene.id, shots, scenes, { after: ["unpin"] }),
      ] });
      const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
      await appendTurn(w.log, oneTurn, prepared);
      await bindAll(w.lifecycle, prepared);
      const [unpin, remove] = (await loaded(w.log)).actions;
      assert.equal(unpin!.shown.title, `Unpin 2 shots of ${scene.title}`);
      assert.equal(production(w).spine?.revision, 3, "preparing writes nothing");

      assert.equal((await decide(w.lifecycle, w.log, remove!)).reason, "dependency-blocked");
      assert.equal((await decide(w.lifecycle, w.log, unpin!)).status, "completed");
      assert.equal(production(w).spine?.revision, 4, "both shots are unpinned as one revision");
      assert.deepEqual(production(w).spine?.anchors, {});
      assert.equal((await decide(w.lifecycle, w.log, remove!)).status, "completed");
      const left = orderedShots(production(w).scenes.find((candidate) => candidate.id === scene.id)!).map((shot) => shot.id);
      assert.deepEqual(left, orderedShots(scene).slice(2).map((shot) => shot.id));
    });

    // Marking the song's sections from the scenes carries no markers: its authority reads the
    // scenes. The deletion's dry run did not, so it refused that card, left the song a revision
    // behind, passed over the unpin after it, and refused the deletion for the pins the unpin
    // clears (codex on PR 3265).
    it("prepares the sections from the scenes, the unpin and the deletion after them in one turn, and all three land in order", async () => {
      const w = await songWorld();
      const { scene, shots } = await pinnedScene(w);
      // No fixture scene has a place in the song, and no command gives a scene one after creation.
      const path = `productions/${PRODUCTION}/scenes/${production(w).sceneFiles[scene.id]}.json`;
      const raw = await readFile(join(w.store.dir, path), "utf8");
      await w.store.commit({ kind: "scene-window", source: "test", files: [{ path, action: "replace", baseHash: `sha256:${createHash("sha256").update(raw).digest("hex")}`,
        content: `${JSON.stringify({ ...JSON.parse(raw), songWindow: { startSec: 0, endSec: 16 } }, null, 2)}\n` }] });
      const spine = spineRead(w.store), scenes = sceneRead(w, scene.id);
      const card = (ref: string, after: string[], baseRevision: number, command: unknown) => ModelWorldChatActionSchema.parse({
        kind: "audio-spine-command", productionId: PRODUCTION, ref, ...(after.length > 0 ? { after } : {}), baseRevision, command, checkReceiptIds: [spine.id] });
      const oneTurn = turn(w.conversationId, context, { receipts: [spine, scenes], actions: [
        card("sections", [], 3, { kind: "mark-sections-from-scenes" }),
        card("unpin", ["sections"], 4, { kind: "delete-anchors", shotIds: shots.map((shot) => shot.id) }),
        deletion(scene.id, shots, scenes, { after: ["unpin"] }),
      ] });
      const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
      await appendTurn(w.log, oneTurn, prepared);
      await bindAll(w.lifecycle, prepared);
      const cards = (await loaded(w.log)).actions;
      assert.equal(cards.length, 3, "the deletion is offered with the two cards it waits on");
      assert.equal(production(w).spine?.revision, 3, "preparing writes nothing");

      for (const one of cards) assert.equal((await decide(w.lifecycle, w.log, one)).status, "completed", one.shown.title);
      assert.equal(production(w).spine?.revision, 5);
      assert.deepEqual(production(w).spine?.markers.map((marker) => marker.kind === "section" ? [marker.label, marker.atSec] : null), [[scene.title, 0]]);
      assert.deepEqual(production(w).spine?.anchors, {});
      const left = orderedShots(production(w).scenes.find((candidate) => candidate.id === scene.id)!).map((shot) => shot.id);
      assert.deepEqual(left, orderedShots(scene).slice(2).map((shot) => shot.id));
    });

    it("tells Arke to unpin several shots on one card, and to unpin before it deletes", () => {
      const spine = describeAction("audio-spine-command")!;
      assert.match(spine.description, /To unpin several shots use one delete-anchors \{shotIds\} card/);
      assert.ok("fields" in spine && spine.fields!.some((field) => /delete-anchors \{[^}]*shotIds: array<string>\}/.test(field)), "the command is in the fields Arke is shown");
      assert.match(describeAction("production-scene-command")!.description,
        /delete-shot is refused while its shot is pinned to the song.*Unpin first: one audio-spine-command card with delete-anchors \{shotIds\}.*the deletion card after it/);
    });

    it("still refuses a shot with an accepted take, and an unpin before it clears only the pin", async () => {
      const w = await songWorld();
      const scene = production(w).scenes.find((candidate) => candidate.id === "sc_04")!;
      const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
      assert.ok(production(w).selections[shot.id]?.acceptedTakeId, "the fixture's shot has an accepted take");
      await applyProductionSpineCommand(w.store, { productionId: PRODUCTION, baseRevision: null, command: { kind: "create", trackArtifactId: w.song } }, { source: "test" });
      await pinShots(w, [shot], 1);
      const spine = spineRead(w.store), scenes = sceneRead(w, scene.id);
      const ACCEPTED = `shot ${shot.number} has an accepted take — reject it first, or the footage is left belonging to nothing`;
      const reasons = (actions: ReturnType<typeof deletion>[]) => {
        try { prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, context, { receipts: [spine, scenes], actions })); }
        catch (error) { return error instanceof SceneCommandRefused ? error.reasons : [String(error)]; }
        return [];
      };

      assert.deepEqual(reasons([deletion(scene.id, [shot], scenes)]), [ACCEPTED, ANCHORED(shot.number)]);
      assert.deepEqual(reasons([
        ModelWorldChatActionSchema.parse({ kind: "audio-spine-command", productionId: PRODUCTION, ref: "unpin", baseRevision: 2,
          command: { kind: "delete-anchors", shotIds: [shot.id] }, checkReceiptIds: [spine.id] }),
        deletion(scene.id, [shot], scenes, { after: ["unpin"] }),
      ]), [ACCEPTED], "the take is not the unpin's to clear");
    });
  });

  // Four set-anchor cards chained with after: the first prepared and the rest were refused, each
  // previewed against the live spine rather than the one the cards before it leave (issue 3103).
  it("prepares the song, its marks and pinned shots chained in one turn, and approves them in order (issue 3103)", async () => {
    const w = await songWorld();
    const spine = () => w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!.spine;
    const shots = w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!.scenes
      .map((scene) => orderedShots(scene)).find((ordered) => ordered.length >= 2)!.slice(0, 2);
    const read = spineRead(w.store);
    const card = (ref: string, after: string[], baseRevision: number | null, command: unknown) => ModelWorldChatActionSchema.parse({
      kind: "audio-spine-command", productionId: PRODUCTION, ref, ...(after.length > 0 ? { after } : {}), baseRevision, command, checkReceiptIds: [read.id] });
    const marker = (index: number, label: string, atSec: number) => ({ kind: "section", id: `mk_01J8G${"0".repeat(20)}${index}`, label, atSec, source: "json" });
    const oneTurn = turn(w.conversationId, context, { receipts: [read], actions: [
      card("song", [], null, { kind: "create", trackArtifactId: w.song }),
      card("marks", ["song"], 1, { kind: "import-markers", format: "json", markers: [marker(1, "Intro", 0), marker(2, "Verse 1", 16)] }),
      card("first", ["marks"], 2, { kind: "set-anchor", shotId: shots[0]!.id, anchor: { startSec: 0, endSec: 4 } }),
      card("second", ["first"], 3, { kind: "set-anchor", shotId: shots[1]!.id, anchor: { startSec: 4, endSec: 9 } }),
    ] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const cards = (await loaded(w.log)).actions;
    assert.equal(cards.length, 4, "every card prepares against the spine the ones before it leave");
    assert.equal(spine(), null, "preparing writes nothing");
    assert.equal((await decide(w.lifecycle, w.log, cards[3]!)).reason, "dependency-blocked");
    for (const one of cards) assert.equal((await decide(w.lifecycle, w.log, one)).status, "completed", one.shown.title);
    assert.equal(spine()?.revision, 4);
    assert.deepEqual(spine()?.markers.map((one) => one.kind === "section" ? one.label : one.text), ["Intro", "Verse 1"]);
    assert.deepEqual(Object.keys(spine()?.anchors ?? {}).sort(), shots.map((shot) => shot.id).sort());
  });

  // Its spine read moves under the cards it waits on, but the shots and tracks that read showed do
  // not: a shot rewritten after the card was prepared must not be pinned unseen (codex on PR 3129).
  it("goes stale when a shot it pins changes after it was prepared, though the spine it waits on may move", async () => {
    const w = await songWorld();
    const production = () => w.store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
    const scene = production().scenes.find((candidate) => orderedShots(candidate).length > 0)!;
    const shot = orderedShots(scene)[0]!;
    const read = spineRead(w.store);
    const card = (ref: string, after: string[], baseRevision: number | null, command: unknown) => ModelWorldChatActionSchema.parse({
      kind: "audio-spine-command", productionId: PRODUCTION, ref, ...(after.length > 0 ? { after } : {}), baseRevision, command, checkReceiptIds: [read.id] });
    const oneTurn = turn(w.conversationId, context, { receipts: [read], actions: [
      card("song", [], null, { kind: "create", trackArtifactId: w.song }),
      card("pin", ["song"], 1, { kind: "set-anchor", shotId: shot.id, anchor: { startSec: 0, endSec: 4 } }),
    ] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, oneTurn);
    await appendTurn(w.log, oneTurn, prepared);
    await bindAll(w.lifecycle, prepared);
    const [song, pin] = (await loaded(w.log)).actions;
    assert.equal((await decide(w.lifecycle, w.log, song!)).status, "completed");
    await applySceneCommand(w.store, { productionId: PRODUCTION, sceneId: scene.id, sceneFile: production().sceneFiles[scene.id]!,
      baseVersion: scene.version, command: { kind: "edit-shot", shotId: shot.id, change: { title: "A different shot now" } } });
    assert.equal((await decide(w.lifecycle, w.log, pin!)).reason, "stale");
    assert.deepEqual(production().spine?.anchors, {}, "nothing is pinned");
  });
});

/**
 * A film's sound is made from its words alone, by the route that prices it (issue 3409): its card
 * reads list_generation_routes, and the scenes, sheets and voices a line is spoken from are neither
 * needed nor a stand-in for it.
 */
describe("a film's sound reads only the generation routes (issue 3409)", () => {
  const context = { kind: "production" as const, productionId: PRODUCTION };
  const sound = { kind: "production-audio-generation" as const, productionId: PRODUCTION, request: { operation: "sound" as const, cue: "ambience" as const,
    name: "Kitchen at night", heard: "The kitchen after service.", prompt: "A small restaurant kitchen at night, fridge hum. Close and dry, no music." } };

  it("prepares on the routes read alone, quotes the loops on the card and queues them only on approval", async () => {
    const enqueued: EnqueueInput[] = [];
    const w = await setup(context, store => ({ getGenerationRouteRows: () => [], productionAudioQuotes: new GenerationQuotes(store,
      productionAudioGenerationSource(store, { manifest: SHIPPED_MANIFEST, settings: async () => null,
        providers: () => [{ id: "elevenlabs", configured: true, validation: "valid", fault: null, probes: [{ capability: "sound-effect", available: true }] }],
        jobs: () => [], reader: async () => {}, narrator: async () => null, freeze: input => input, tools: null, confirmUploads: async () => {} }),
      { enqueue: async input => { enqueued.push(input); }, jobs: () => [] }) }));
    const routes = currentReceipt(w.store, "generation-routes");
    const one = turn(w.conversationId, context, { receipts: [routes], actions: [ModelWorldChatActionSchema.parse({ ...sound, checkReceiptIds: [routes.id] })] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one, w.actionDeps);
    await appendTurn(w.log, one, prepared); await bindAll(w.lifecycle, prepared);
    const card = (await loaded(w.log)).actions.at(-1)!;
    assert.equal(card.status, "pending");
    assert.equal(card.shown.title, "Ambience: Kitchen at night · two seamless loops, 30 s and 23 s");
    assert.ok(card.shown.body.family === "generation" && card.shown.body.estimatedMicroUsd === 106_000);
    assert.deepEqual(card.baseObservations.map(observation => observation.requirement), ["generation-routes"]);
    assert.equal(enqueued.length, 0, "nothing is sent before approval");
    assert.equal((await decide(w.lifecycle, w.log, card)).status, "queued");
    assert.deepEqual(enqueued.map(input => [input.target.kind, input.params.durationSec]), [["production-sound", 30], ["production-sound", 23]]);
  });

  it("refuses a sound without the routes read, naming it", async () => {
    const w = await setup(context, { getGenerationRouteRows: () => [] });
    const reads = [currentReceipt(w.store, "scenes", PRODUCTION), currentReceipt(w.store, "sheets"), currentReceipt(w.store, "voices")];
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, context, { receipts: reads,
      actions: [ModelWorldChatActionSchema.parse({ ...sound, checkReceiptIds: reads.map(read => read.id) })] }), w.actionDeps),
      /A production-audio-generation action requires a complete current generation-routes read\./);
  });

  // The kind's registered reads are now only what every operation shares, which is nothing; a line's
  // are held here, where the turn's action is checked.
  it("still holds a line's operations to the scenes, sheets and voices it is spoken from", async () => {
    const w = await setup(context, { getGenerationRouteRows: () => [] });
    const routes = currentReceipt(w.store, "generation-routes");
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, context, { receipts: [routes],
      actions: [ModelWorldChatActionSchema.parse({ kind: "production-audio-generation", productionId: PRODUCTION, request: { operation: "voice-line", shotId: "sh_12" },
        checkReceiptIds: [routes.id] })] }), w.actionDeps),
      /requires a complete current scenes read\..*requires a complete current sheets read\..*requires a complete current voices read\./s);
  });
});

/*
 * A cut's joins get their verdicts through one card (issue 3451). A chapter of clips made apart
 * went to its owner with people or props jumping at nine of sixteen joins, and nothing kept which
 * joins anyone had looked at. The card files what a page of joins showed, beside the cut, and is
 * refused once either side of a join it names has been edited: the two frames it judged are no
 * longer the two that meet.
 */
describe("a cut's join verdicts are filed by one card (issue 3451)", () => {
  const context = { kind: "production" as const, productionId: PRODUCTION };
  type World = Awaited<ReturnType<typeof setup>>;
  const production = (w: World) => w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!;
  const timeline = (w: World) => { const state = production(w).timeline; if (state?.status !== "ready") throw new Error("Missing timeline"); return state.timeline; };
  const joinsCheck = (w: World) => cutChecks({ production: production(w), timeline: timeline(w), artifacts: w.store.getBundle().artifacts }).find(item => item.id === "joins");
  const edit = (w: World, commands: TimelineClipCommand[]) => applyTimelineCommand(w.store, PRODUCTION, { kind: "commands", commands,
    baseRevision: production(w).timeline?.status === "ready" ? timeline(w).revision : null, sourceFingerprint: storyTimelineFingerprint(production(w)) });
  /** Shot 12's take and shot 13's, back to back: one join between two made clips. */
  async function cut(w: World) {
    const take = (id: `cl_${string}`, takeId: string, startFrame: number, label: string): TimelineClipCommand => ({ kind: "place", trackId: "tr_picture",
      clip: { id, startFrame, durationFrames: 72, sourceInFrames: 0, source: { kind: "take", takeId: takeId as never, label } } });
    await edit(w, [take("cl_rail", "tk_01J8F0000000000000000000B2", 0, "Maren at the rail"), take("cl_lamps", "tk_01J8D0000000000000000000D4", 72, "The lamps answer")]);
    return savedCutJoins(production(w))[0]!;
  }
  const file = (verdicts: JoinVerdictInput[], checkReceiptIds: string[]) =>
    ModelWorldChatActionSchema.parse({ kind: "production-join-verdicts", productionId: PRODUCTION, verdicts, checkReceiptIds });
  /** A picture the turn was shown, as a people sheet is recorded: what a verdict cites, a look and never a read of a target. */
  const looked = () => ({ id: newId("check"), runId: newId("run"), tool: "view-image", status: "complete", consulted: [], at: AT, querySummary: "People sheet: Maren Kest in scene 4",
    image: { id: `people:${PRODUCTION}:sc_04:maren-kest:1`, label: "People sheet: Maren Kest in scene 4", sourceHash: `sha256:${"b".repeat(64)}`, renditionHash: `sha256:${"c".repeat(64)}`,
      width: 1024, height: 768, posterOnly: false } }) as WorldChatCheckReceipt;
  async function card(w: World, verdicts: JoinVerdictInput[]) {
    const receipts = [looked()];
    const one = turn(w.conversationId, context, { receipts, actions: [file(verdicts, receipts.map(receipt => receipt.id))] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    await appendTurn(w.log, one, prepared);
    await bindAll(w.lifecycle, prepared);
    return (await loaded(w.log)).actions.find(action => action.actionId === prepared[0]!.intent.actionId)!;
  }

  it("names each join by its time and its two clips, files on approval, and changes neither the cut nor the world's schema", async () => {
    const w = await setup(context), join = await cut(w);
    const before = { schema: w.store.getBundle().meta.schemaVersion, revision: timeline(w).revision };
    // The people sheet it cites as its grounds is left out of the card's reads, not refused as one that read no target.
    const shown = await card(w, [{ key: join.key, verdict: "does-not-hold", note: "her coat is open, then buttoned" }]);
    assert.equal(shown.actionKind, "world-chat-production-join-verdicts");
    assert.equal(shown.shown.title, "File 1 join verdict");
    assert.deepEqual(shown.shown.affectedTargets.map(target => [target.kind, target.id]), [["production", PRODUCTION]]);
    assert.deepEqual(shown.baseObservations, [], "a verdict is held by the join it names, not by a read");
    if (shown.shown.body.family !== "command") throw new Error("Wrong family");
    assert.deepEqual(shown.shown.body.commands, [{ label: "0:03.0 · Maren at the rail → The lamps answer", detail: "Does not hold · her coat is open, then buttoned" }]);
    assert.deepEqual([shown.shown.body.expectedResult, shown.shown.body.undoAvailable], ["1 does not hold", false]);
    assert.equal(production(w).joinVerdicts, undefined, "nothing is filed before approval");
    assert.equal(joinsCheck(w)?.says, "1 of 1 not looked at");

    assert.equal((await decide(w.lifecycle, w.log, shown)).status, "completed");
    const done = (await loaded(w.log)).actions.find(action => action.actionId === shown.actionId)!;
    assert.deepEqual([done.receipt?.kind, done.receipt?.summary], ["join-verdicts", "1 join verdict filed beside the cut."]);
    const filed = production(w).joinVerdicts?.[join.key];
    assert.deepEqual([filed?.verdict, filed?.note, filed?.by, filed?.requestId], ["does-not-hold", "her coat is open, then buttoned", `world-chat:${w.conversationId}`, shown.actionId]);
    assert.deepEqual(joinsCheck(w), { id: "joins", result: "fix", says: "1 does not hold", clipIds: ["cl_lamps"] });
    assert.deepEqual({ schema: w.store.getBundle().meta.schemaVersion, revision: timeline(w).revision }, before, "an older build still opens the world, and the cut is the cut");
  });

  it("is refused once either side of its join was edited: stale at approval, and never prepared for a join the cut no longer has", async () => {
    const w = await setup(context), join = await cut(w);
    const pending = await card(w, [{ key: join.key, verdict: "holds" }]);
    // The clip coming in loses its first half second and is closed up: another first frame meets the same last one.
    await edit(w, [{ kind: "trim", clipId: "cl_lamps", edge: "start", deltaFrames: 12 }, { kind: "move-to-frame", clipId: "cl_lamps", startFrame: 72 }]);
    const [now] = savedCutJoins(production(w));
    assert.notEqual(now!.key, join.key);
    assert.equal((await decide(w.lifecycle, w.log, pending)).status, "stale");
    assert.equal(production(w).joinVerdicts, undefined, "nothing was filed for two frames that no longer meet");
    const late = looked();
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, context, { receipts: [late], actions: [file([{ key: join.key, verdict: "holds" }], [late.id])] })),
      /A join named here is not in the cut as it stands: either side of it was edited after its page was made\./);
    // Judged again from a page of the cut as it stands, the join's verdict is filed.
    const again = await card(w, [{ key: now!.key, verdict: "deliberate" }]);
    assert.equal((await decide(w.lifecycle, w.log, again)).status, "completed");
    assert.deepEqual(joinsCheck(w), { id: "joins", result: "pass", says: "1 deliberate" });
  });

  it("a join that does not hold says what changed, a key is one a page gave, and a verdict cites what it was judged from", () => {
    const seen = [newId("check")];
    assert.throws(() => file([{ key: "jn_0f3a9c5e7b1d2468", verdict: "does-not-hold" }], seen), /A join that does not hold says what changed\./);
    assert.throws(() => file([{ key: "the join at 0:03", verdict: "holds" }], seen), /expected a join's key from the page of joins/);
    assert.throws(() => file([{ key: "jn_0f3a9c5e7b1d2468", verdict: "holds" }], []), /checkReceiptIds/);
  });
});

/*
 * What a take's strip showed of its acting is filed through one card (issue 3452). A man stood
 * motionless for seven seconds while the woman opposite spoke, and a hurt line was played smiling,
 * after every take had passed its checks. The card files the look beside the take, and is refused
 * once the take is trimmed again: the frames it judged are no longer the ones its shot plays.
 */
describe("a take's look is filed by one card (issue 3452)", () => {
  const context = { kind: "production" as const, productionId: PRODUCTION };
  type World = Awaited<ReturnType<typeof setup>>;
  const TAKE = "tk_01M8VEWS0000000000000000C1";
  const production = (w: World) => w.store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!;
  const take = (w: World) => production(w).takes.find(row => row.id === TAKE)!;
  /** Shot 12's take, chosen: a clip of its own with its media's hash, as one that landed is. */
  async function landedTake(w: World) {
    const base = JSON.parse(await readFile(join(w.store.dir, `productions/${PRODUCTION}/takes/tk_01J8C0000000000000000000C3/take.json`), "utf8"));
    const clip = Buffer.from("RAIL looked at"), sha = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
    const selectionsRaw = await readFile(join(w.store.dir, `productions/${PRODUCTION}/selections.json`)), selections = JSON.parse(selectionsRaw.toString("utf8"));
    await w.store.commit({ kind: "media-fixture", source: "test", files: [
      { path: `productions/${PRODUCTION}/takes/${TAKE}/take.json`, action: "create", baseHash: null, content: JSON.stringify({ ...base, id: TAKE, coversShots: ["sh_12"], mediaHash: sha(clip) }) },
      { path: `productions/${PRODUCTION}/takes/${TAKE}/clip.mp4`, action: "create", baseHash: null, encoding: "base64", content: clip.toString("base64") },
      { path: `productions/${PRODUCTION}/selections.json`, action: "replace", baseHash: sha(selectionsRaw), content: JSON.stringify({ ...selections, sh_12: { ...selections.sh_12, acceptedTakeId: TAKE } }) }] });
    return takeLookKey(production(w), take(w))!;
  }
  const answers = { performance: { answer: "does-not-play", note: "smiles through the hurt line" }, presence: { answer: "throughout" }, places: { answer: "as-placed" },
    likeness: { answer: "does-not-match", note: "her face rounder than her photo" }, set: { answer: "moves", note: "the street slides past the window from 2 s" },
    light: { answer: "holds" }, camera: { answer: "as-written" } } as const;
  const file = (looks: TakeLookInput[], checkReceiptIds: string[]) => ModelWorldChatActionSchema.parse({ kind: "production-take-looks", productionId: PRODUCTION, looks, checkReceiptIds });
  /** The take's strip, as take_strip records it: a picture looked at, named by the key and the photo it opens on (Maren's). */
  const strip = (key: string, photo = "head-front.png") => ({ id: newId("check"), runId: newId("run"), tool: "view-image", status: "complete", consulted: [], at: AT, querySummary: "Take strip: shot 12",
    image: { id: takeStripImageId(PRODUCTION, key, { "maren-kest": photo }), label: "Take strip: shot 12", sourceHash: `sha256:${"b".repeat(64)}`, renditionHash: `sha256:${"c".repeat(64)}`,
      width: 1488, height: 1160, posterOnly: true } }) as WorldChatCheckReceipt;
  async function card(w: World, key: string, photo?: string) {
    const receipts = [strip(key, photo)];
    const one = turn(w.conversationId, context, { receipts, actions: [file([{ key, ...answers }], receipts.map(receipt => receipt.id))] });
    const prepared = prepareWorldChatActions(w.store, w.lifecycle, one);
    await appendTurn(w.log, one, prepared);
    await bindAll(w.lifecycle, prepared);
    return (await loaded(w.log)).actions.find(action => action.actionId === prepared[0]!.intent.actionId)!;
  }

  it("shows each take's seven answers, files on approval beside the take, and changes neither the take nor the world's schema", async () => {
    const w = await setup(context), key = await landedTake(w), schema = w.store.getBundle().meta.schemaVersion;
    const shown = await card(w, key);
    assert.equal(shown.actionKind, "world-chat-production-take-looks");
    assert.equal(shown.shown.title, "File 1 take look");
    assert.deepEqual(shown.baseObservations, [], "a look is held by the take its key names, not by a read");
    if (shown.shown.body.family !== "command") throw new Error("Wrong family");
    assert.deepEqual(shown.shown.body.commands, [{ label: `Shot 12 · Maren at the rail, listening · ${TAKE}`,
      detail: "Performance: Does not play it (smiles through the hurt line) · Everyone in: Throughout · Places: As placed · Likeness: Does not match (her face rounder than her photo) · Set: Moves (the street slides past the window from 2 s) · Light: Holds · Camera: As written" }]);
    assert.deepEqual([shown.shown.body.expectedResult, shown.shown.body.undoAvailable], ["1 does not play it", false]);
    assert.equal(currentTakeLook(production(w), take(w)), null, "nothing is filed before approval");

    assert.equal((await decide(w.lifecycle, w.log, shown)).status, "completed");
    const done = (await loaded(w.log)).actions.find(action => action.actionId === shown.actionId)!;
    assert.deepEqual([done.receipt?.kind, done.receipt?.summary], ["take-looks", "1 take look filed beside the takes."]);
    const filed = currentTakeLook(production(w), take(w));
    assert.deepEqual([filed?.performance, filed?.likeness, filed?.set, filed?.by, filed?.requestId], [answers.performance, answers.likeness, answers.set, `world-chat:${w.conversationId}`, shown.actionId]);
    assert.equal(w.store.getBundle().meta.schemaVersion, schema, "an older build still opens the world");
  });

  it("is refused once its take is trimmed: stale at approval, and never prepared for a take as it no longer stands", async () => {
    const w = await setup(context), key = await landedTake(w);
    const pending = await card(w, key);
    await setTrim(w.store, production(w), { shotId: "sh_12", trimInSec: 1.5 });
    assert.equal((await decide(w.lifecycle, w.log, pending)).status, "stale");
    assert.equal(currentTakeLook(production(w), take(w)), null, "nothing was filed for frames its shot no longer plays");
    const late = strip(key);
    assert.throws(() => prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, context, { receipts: [late], actions: [file([{ key, ...answers }], [late.id])] })),
      /A take named here is not as its strip showed it/);
    // Looked at again as its shot plays it now, its look is filed.
    const again = await card(w, takeLookKey(production(w), take(w))!);
    assert.equal((await decide(w.lifecycle, w.log, again)).status, "completed");
    assert.ok(currentTakeLook(production(w), take(w)));
  });

  /* Review of PR 3499: a photo replaced between the strip and approval was filed as if the faces had been held against it. */
  it("freezes the photo the strip opened on, and goes stale when it is replaced before approval", async () => {
    const w = await setup(context), key = await landedTake(w);
    const shown = strip(key), [made] = prepareWorldChatActions(w.store, w.lifecycle, turn(w.conversationId, context, { receipts: [shown], actions: [file([{ key, ...answers }], [shown.id])] }));
    assert.deepEqual(made!.payload.kind === "world-chat-production-take-looks" && made!.payload.photos, { [key]: { "maren-kest": "head-front.png" } }, "the card freezes the photo its strip opened on");
    const pending = await card(w, key);
    const raw = await readFile(join(w.store.dir, "references/maren-kest/kit.json")), kit = JSON.parse(raw.toString("utf8"));
    await w.store.commit({ kind: "media-fixture", source: "test", files: [{ path: "references/maren-kest/kit.json", action: "replace",
      baseHash: `sha256:${createHash("sha256").update(raw).digest("hex")}`, content: JSON.stringify({ ...kit, mainPhoto: { ...kit.mainPhoto, file: "takes/tk_01M8PH0T0000000000000000P1/main-photo-1.png" } }) }] });
    assert.equal((await decide(w.lifecycle, w.log, pending)).status, "stale");
    assert.equal(currentTakeLook(production(w), take(w)), null, "nothing was filed against a photo nobody compared");
    // Looked at again beside the photo she has now, it files (a strip of the old one is refused by the turn's look check: cut-look.test.ts).
    const again = await card(w, key, "takes/tk_01M8PH0T0000000000000000P1/main-photo-1.png");
    assert.equal((await decide(w.lifecycle, w.log, again)).status, "completed");
    assert.deepEqual(currentTakeLook(production(w), take(w))?.likenessPhotos, { "maren-kest": "takes/tk_01M8PH0T0000000000000000P1/main-photo-1.png" });
  });

  it("a no answer says what was seen, a key is one a strip gave, and a look cites what it was judged from", () => {
    const seen = [newId("check")], key = "tl_0f3a9c5e7b1d2468";
    assert.throws(() => file([{ key, ...answers, performance: { answer: "does-not-play" } }], seen), /A take that does not play its note says what it plays instead\./);
    assert.throws(() => file([{ key, ...answers, presence: { answer: "not-throughout" } }], seen), /Say who is not in the take throughout, and when\./);
    assert.throws(() => file([{ key, ...answers, likeness: { answer: "does-not-match" } }], seen), /Say whose face is not their main photo's, and what differs\./);
    assert.throws(() => file([{ key, ...answers, set: { answer: "moves" } }], seen), /Say what moved outside or behind the action, and when\./);
    assert.throws(() => file([{ key: "shot 12's take", ...answers }], seen), /expected a take's key from take_strip/);
    assert.throws(() => file([{ key, ...answers }, { key, ...answers }], seen), /A take is given one look/);
    assert.throws(() => file([{ key, ...answers }], []), /checkReceiptIds/);
  });
});
