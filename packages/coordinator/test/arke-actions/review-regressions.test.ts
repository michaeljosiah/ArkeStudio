import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { ART_DIRECTION_PATH, JobSchema, LOCAL_ACTOR_ID, newId, orderedShots, orderedTrackClips, stageShot, ulid, type ArkeGenerationBody, type DomainEvent, type Job, type ModelManifest } from "@arke-studio/contracts";
import { ConversationActionLifecycle } from "../../src/arke-actions/lifecycle.js";
import { openBenchSession } from "../../src/bench/service.js";
import { productionReadFence } from "../../src/world-chat/production-reads.js";
import { benchReadRows } from "../../src/bench/chat-reads.js";
import { Coordinator } from "../../src/coordinator.js";
import { setOwner } from "../../src/artifacts/filing.js";
import type { FfmpegRunner } from "../../src/takes/export.js";
import { applySceneCommand } from "../../src/productions/scene-commands.js";
import { worldChatActionAdapters } from "../../src/world-chat/actions.js";
import { recordTakesFromJob } from "../../src/takes/arrival.js";
import { encodePng, solidImage } from "../../src/references/png.js";
import { discoverConversations } from "../../src/world-chat/discover.js";
import { foldConversation } from "../../src/world-chat/fold.js";
import { conversationDir, WorldChatStore } from "../../src/world-chat/store.js";
import { chaptersFence, jobsFence, sceneFence, storyFence, takesFence, timelineFence, worldMetadataFence } from "../../src/world-chat/target-reads.js";
import { DRAFT_CHANGED_DETAIL, ProposalManager } from "../../src/gate/proposals.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import { WorldStateStaleError } from "../../src/world/store.js";
import { sha256 } from "../../src/world/text-files.js";
import { closeOnCleanup } from "../tmp.js";
import { assembleStory } from "../productions/assemble.js";
import { makeTempRoot, WORLD_ID } from "../world/helpers.js";
import { fakeJobQueue } from "../fake-job-queue.js";

const AT = "2026-09-04T12:00:00.000Z";

async function setup(ffmpeg?: FfmpegRunner, manifest?: ModelManifest) {
  const made = await makeTempRoot();
  const provider = new FsWorldProvider(made.root, { clock: () => AT });
  closeOnCleanup(() => provider.close());
  await provider.loadWorld(WORLD_ID);
  const events: DomainEvent[] = [];
  const coordinator = new Coordinator({ provider, adapter: null, ffmpeg, manifest, changeLogPath: join(made.root, "logs/changes.jsonl"), appVersion: "test", observeEvent: (event) => events.push(event) });
  const internal = coordinator;
  return { ...made, provider, store: provider.openStore()!, gate: provider.gate()!, coordinator, internal, events };
}

for (const status of ["succeeded", "failed", "cancelled"] as const) it(`settles a quoted production card live when its job ${status}`, async () => {
  const w = await setup(undefined, { manifestVersion: 1, generated: "2026-10-03", models: [{ id: "test-image", provider: "fal", capability: "image", displayName: "Test image",
    accepts: { referenceImages: 16, startFrame: false, endFrame: false }, limits: { aspects: ["16:9"] }, pricing: { kind: "perImage", microUsdPerImage: 40_000 } }] });
  await w.coordinator.openWorld(WORLD_ID);
  const internals = w.coordinator;
  const jobs: Job[] = [];
  internals["jobQueue"] = fakeJobQueue(() => jobs);
  internals["enqueueWithSpeechChecks"] = async input => { const job = JobSchema.parse({ ...input, id: newId("jb"), status: "queued", createdAt: AT, updatedAt: AT }); jobs.push(job); return job; };
  const production = w.store.getBundle().productions.find(p => p.meta.id === "saltlight")!;
  const scene = production.scenes.find(s => s.id === "sc_04")!;
  const selections = structuredClone(production.selections);
  const conversationId = newId("cv");
  const log = new WorldChatStore(conversationDir(w.worldDir, conversationId));
  await log.create(conversationId, AT);
  await log.append({ type: "conversation.created", title: "Generate a frame", entryContext: { kind: "scene", productionId: production.meta.id, sceneId: scene.id } }, { at: AT });
  const action = await w.internal["conversationActionLifecycle"](w.store).prepare({
    conversationId, turnId: newId("turn"), worldId: WORLD_ID, actionKind: "world-chat-production-take-generation", productionId: production.meta.id,
    targets: [{ kind: "shot", id: "sh_12" }], createdAt: AT,
    payload: { kind: "world-chat-production-take-generation", worldId: WORLD_ID, action: { kind: "production-take-generation", productionId: production.meta.id,
      sceneId: scene.id, target: { kind: "shot", shotId: "sh_12" }, mode: "image", modelId: "test-image", checkReceiptIds: [newId("check")] } },
    baseObservations: [{ requirement: "scenes", target: `${production.meta.id}:${scene.id}`, revisionOrDigest: sceneFence(production, scene.id), complete: true },
      { requirement: "takes", target: production.meta.id, revisionOrDigest: takesFence(production), complete: true }],
  });
  await w.internal.dispatch({ kind: "world-chat-open", worldId: WORLD_ID, conversationId });
  await w.internal.dispatch({ kind: "conversation-action-decide", worldId: WORLD_ID, conversationId, actionId: action.actionId,
    requestId: ulid(), decision: "approve", expectedStatus: "pending", expectedConversationSeq: foldConversation(conversationId, AT, (await log.read()).events).view.seq });
  assert.equal(w.coordinator.getState().worldChat?.actions[0]?.status, "queued");
  assert.equal(jobs.length, 1);
  jobs[0] = { ...jobs[0]!, status };
  w.coordinator.emit({ type: "job.updated", at: AT, job: jobs[0] });
  await Promise.all(w.internal["backgroundWork"]);
  assert.equal(w.coordinator.getState().worldChat?.actions[0]?.status, "queued", "the first terminal update precedes filing and ledger settlement");
  jobs[0] = { ...jobs[0]!, status, ...(status === "succeeded" ? { landedFiles: ["incoming/chat-frame.png"], finalization: { status: "pending", error: null, updatedAt: AT } } : {}) };
  if (status === "succeeded") {
    w.coordinator.emit({ type: "job.updated", at: AT, job: jobs[0] });
    await Promise.all(w.internal["backgroundWork"]);
    assert.equal(w.coordinator.getState().worldChat?.actions[0]?.status, "queued", "provider success waits for candidate filing");
    jobs[0] = { ...jobs[0], finalization: { status: "failed", error: "Local filing interrupted", updatedAt: AT } };
    w.coordinator.emit({ type: "job.updated", at: AT, job: jobs[0] });
    await Promise.all(w.internal["backgroundWork"]);
    assert.equal(w.coordinator.getState().worldChat?.actions[0]?.status, "running", "a paid result stays active while Activity repairs local filing");
    assert.equal(w.coordinator.getState().worldChat?.actions[0]?.receipt, undefined);
    await mkdir(join(w.worldDir, "incoming"), { recursive: true });
    await writeFile(join(w.worldDir, "incoming/chat-frame.png"), encodePng(solidImage(4, 4, [20, 40, 60, 255])));
    await recordTakesFromJob(w.store, jobs[0], null);
    jobs[0] = { ...jobs[0], finalization: { status: "complete", error: null, updatedAt: AT } };
  }
  w.coordinator.emit({ type: "job.updated", at: AT, job: jobs[0] });
  if (status !== "succeeded") await internals["onJobTerminal"](jobs[0]);
  await Promise.all(w.internal["backgroundWork"]);
  const settled = w.coordinator.getState().worldChat?.actions[0];
  assert.equal(settled?.status, status === "succeeded" ? "completed" : status);
  assert.equal(settled?.receipt?.generation?.authorized, 1);
  assert.deepEqual(w.store.getBundle().productions.find(p => p.meta.id === production.meta.id)!.selections, selections);
  const count = (await log.read()).events.length;
  w.coordinator.emit({ type: "job.updated", at: AT, job: jobs[0] });
  await Promise.all(w.internal["backgroundWork"]);
  assert.equal((await log.read()).events.length, count, "duplicate terminal updates cannot settle or dispatch twice");
});

for (const decision of ["accept", "card-accept", "discard", "journal-discard"] as const) {
  it(`reconciles an overview card after ${decision} through the proposal panel (#953)`, async () => {
    const w = await setup();
    await w.coordinator.openWorld(WORLD_ID);
    const production = w.store.getBundle().productions.find((p) => p.meta.id === "the-ledger-of-nights")!;
    const conversationId = newId("cv");
    const log = new WorldChatStore(conversationDir(w.worldDir, conversationId));
    await log.create(conversationId, AT);
    await log.append({ type: "conversation.created", title: "Overview", entryContext: { kind: "production", productionId: production.meta.id } }, { at: AT });
    const lifecycle = w.internal["conversationActionLifecycle"](w.store);
    const action = await lifecycle.prepare({
      conversationId, turnId: newId("turn"), worldId: WORLD_ID,
      actionKind: "world-chat-production-overview", productionId: production.meta.id,
      targets: [{ kind: "story", id: production.meta.id }],
      payload: { kind: "world-chat-production-overview", worldId: WORLD_ID,
        action: { kind: "production-overview", productionId: production.meta.id,
          changes: { logline: "The last watch finds a missing page." }, checkReceiptIds: [newId("check")] } },
      baseObservations: [{ requirement: "story", target: production.meta.id, revisionOrDigest: storyFence(production), complete: true }],
      createdAt: AT,
    });
    await w.internal.dispatch({ kind: "world-chat-open", worldId: WORLD_ID, conversationId });
    if (decision === "journal-discard") {
      // The authority landed, but no best-effort conversation resolution was recorded.
      await w.gate.discard(action.authority.id);
      w.coordinator.emit({ type: "proposal.resolved", at: AT, worldId: WORLD_ID, proposalId: action.authority.id, outcome: "discarded" });
    } else if (decision === "card-accept") {
      const seq = foldConversation(conversationId, AT, (await log.read()).events).view.seq;
      await w.internal.dispatch({ kind: "conversation-action-decide", worldId: WORLD_ID, conversationId,
        actionId: action.actionId, requestId: ulid(), decision: "approve", expectedConversationSeq: seq, expectedStatus: "pending" });
    } else {
      await w.internal.dispatch({ kind: decision === "accept" ? "proposal-accept" : "proposal-discard", worldId: WORLD_ID, proposalId: action.authority.id });
    }
    await Promise.all(w.internal["backgroundWork"]);
    const folded = () => log.read().then(({ events }) => foldConversation(conversationId, AT, events).view);
    assert.equal((await folded()).actions[0]!.status, decision.endsWith("accept") ? "completed" : "cancelled");
    assert.equal(w.coordinator.getState().worldChat?.actions[0]?.status, decision.endsWith("accept") ? "completed" : "cancelled", "the open card updates without navigation");
    if (decision.endsWith("accept")) {
      const displayed = w.coordinator.getState().world!.productions.find(p => p.meta.id === production.meta.id)!;
      assert.equal(displayed.story?.logline, "The last watch finds a missing page.", "the rail sees the accepted overview without reopening");
    }
    const count = (await log.read()).events.length;
    w.coordinator.emit({ type: "proposal.resolved", at: AT, worldId: WORLD_ID, proposalId: action.authority.id, outcome: decision.endsWith("accept") ? "accepted" : "discarded" });
    await Promise.all(w.internal["backgroundWork"]);
    assert.equal((await log.read()).events.length, count, "duplicate notifications do not settle or execute twice");
  });
}

it("publishes all six chapters when the outline card completes (#974)", async () => {
  const w = await setup();
  await w.coordinator.openWorld(WORLD_ID);
  const production = w.store.getBundle().productions.find(p => p.meta.id === "the-ledger-of-nights")!;
  const conversationId = newId("cv");
  const log = new WorldChatStore(conversationDir(w.worldDir, conversationId));
  await log.create(conversationId, AT);
  await log.append({ type: "conversation.created", title: "Outline", entryContext: { kind: "production", productionId: production.meta.id } }, { at: AT });
  const action = await w.internal["conversationActionLifecycle"](w.store).prepare({
    conversationId, turnId: newId("turn"), worldId: WORLD_ID, actionKind: "world-chat-production-chapter", productionId: production.meta.id,
    targets: [{ kind: "production", id: production.meta.id }],
    payload: { kind: "world-chat-production-chapter", worldId: WORLD_ID, action: {
      kind: "production-chapter", productionId: production.meta.id, checkReceiptIds: [newId("check")],
      change: { operation: "outline", chapters: Array.from({ length: 6 }, (_, i) => ({ title: `New chapter ${i+1}`, synopsis: `Plan ${i+1}.` })) },
    } },
    baseObservations: [{ requirement: "chapters", target: production.meta.id, revisionOrDigest: chaptersFence(production), complete: true },
      { requirement: "story", target: production.meta.id, revisionOrDigest: storyFence(production), complete: true }], createdAt: AT,
  });
  await w.internal.dispatch({ kind: "world-chat-open", worldId: WORLD_ID, conversationId });
  const seq = foldConversation(conversationId, AT, (await log.read()).events).view.seq;
  await w.internal.dispatch({ kind: "conversation-action-decide", worldId: WORLD_ID, conversationId,
    actionId: action.actionId, requestId: ulid(), decision: "approve", expectedConversationSeq: seq, expectedStatus: "pending" });
  const displayed = w.coordinator.getState().world!.productions.find(p => p.meta.id === production.meta.id)!;
  assert.equal(w.coordinator.getState().worldChat?.actions[0]?.status, "completed");
  assert.equal(displayed.chapters.length, production.chapters.length + 6);
  assert.deepEqual(displayed.chapters, w.store.getBundle().productions.find(p => p.meta.id === production.meta.id)!.chapters);
});

it("does not publish an outcome from a world that was left (#974)", async () => {
  const w = await setup();
  await w.coordinator.openWorld(WORLD_ID);
  const next = await w.provider.createWorld({ name: "Next world" });
  await w.coordinator.openWorld(next.worldId);
  await w.internal["refreshConversationOutcome"](w.store, newId("cv"));
  assert.equal(w.coordinator.getState().world?.meta.worldId, next.worldId);
  assert.equal(w.provider.openStore()?.worldId, next.worldId);
});

it("logs a failed world refresh and sends a reopen notice without a stale snapshot (#974)", async (t) => {
  const w = await setup();
  await w.coordinator.openWorld(WORLD_ID);
  const internals = w.coordinator;
  const snapshots = t.mock.method(internals["transport"], "broadcastSnapshot", () => {});
  const records: unknown[] = [];
  internals["appLog"] = { append: async (record: unknown) => { records.push(record); } } as never;
  t.mock.method(w.provider, "refreshOpenWorld", () => { throw new Error("read failed"); });
  await w.internal["refreshWorldSnapshot"](WORLD_ID);
  assert.equal(snapshots.mock.callCount(), 0);
  assert.ok(records.some(record => (record as { message?: string }).message === "read failed"));
  const notice = w.events.findLast(event => event.type === "command.failed");
  assert.ok(notice?.type === "command.failed");
  assert.match(notice.reason, /Reopen the world/);
});

describe("PR 815 coordinator regressions", () => {
  for (const legacy of [false, true]) {
    it(`publishes a ${legacy ? "legacy" : "new"} world-chat Stage handoff after navigation and clears it on failure`, async () => {
      const w = await setup();
      await w.coordinator.openWorld(WORLD_ID);
      const production = w.store.getBundle().productions.find((candidate) => candidate.meta.id === "saltlight")!;
      const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
      const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
      const staging = stageShot(shot, { cast: ["maren-kest"], sets: ["The Vigil"], durationSec: 4 });
      await applySceneCommand(w.store, { productionId: "saltlight", sceneFile: production.sceneFiles[scene.id]!,
        sceneId: scene.id, baseVersion: scene.version, command: { kind: "edit-stage", shotId: shot.id,
          staging: { cast: staging.cast, sets: staging.sets, keys: staging.keys } } });
      const conversationId = newId("cv");
      const log = new WorldChatStore(conversationDir(w.worldDir, conversationId));
      await log.create(conversationId, AT);
      await log.append({ type: "conversation.created", title: "Stage from world", entryContext: { kind: "world" } }, { at: AT });
      await w.internal.dispatch({ kind: "world-chat-open", worldId: WORLD_ID, conversationId });
      const current = w.store.getBundle().productions.find((candidate) => candidate.meta.id === "saltlight")!;
      const lifecycle = w.internal["conversationActionLifecycle"](w.store);
      const action = await lifecycle.prepare({
        conversationId, turnId: newId("turn"), worldId: WORLD_ID, productionId: "saltlight", actionKind: "world-chat-production-stage-playblast",
        targets: [{ kind: "shot", id: shot.id }, ...(!legacy ? [{ kind: "scene", id: scene.id }] : [])],
        payload: { kind: "world-chat-production-stage-playblast", worldId: WORLD_ID, action: {
          kind: "production-stage-playblast", productionId: "saltlight", sceneId: scene.id, shotId: shot.id, checkReceiptIds: [newId("check")],
        } },
        baseObservations: [{ requirement: "scenes", target: `saltlight:${scene.id}`, revisionOrDigest: sceneFence(current, scene.id), complete: true }], createdAt: AT,
      });
      const seq = foldConversation(conversationId, AT, (await log.read()).events).view.seq;
      const decision = await lifecycle.decide({ kind: "conversation-action-decide", worldId: WORLD_ID, conversationId,
        actionId: action.actionId, requestId: ulid(), decision: "approve", expectedConversationSeq: seq, expectedStatus: "pending" });
      assert.equal(decision.status, "awaiting-host");
      await w.internal["refreshConversations"](w.store);
      await w.internal.dispatch({ kind: "world-chat-open", worldId: WORLD_ID, conversationId: null });
      assert.equal(w.coordinator.getState().worldChat, null);
      assert.deepEqual(w.coordinator.getState().stagePlayblastRequests, [{
        worldId: WORLD_ID, conversationId, actionId: action.actionId, productionId: "saltlight", sceneId: scene.id, shotId: shot.id,
      }]);
      await w.internal.dispatch({ kind: "conversation-action-stage-playblast-complete", worldId: WORLD_ID,
        conversationId, actionId: action.actionId, status: "failed", detail: "The renderer is unavailable." });
      assert.deepEqual(w.coordinator.getState().stagePlayblastRequests, []);
      assert.equal(foldConversation(conversationId, AT, (await log.read()).events).view.actions[0]!.status, "failed");
    });
  }

  it("finishes a durably approved archive during world-open recovery in the moved folder", async (t) => {
    const w = await setup();
    let archivedFolder = "";
    const archive = w.provider.archiveWorld.bind(w.provider);
    t.mock.method(w.provider, "archiveWorld", async (...args: Parameters<typeof archive>) => {
      const result = await archive(...args);
      archivedFolder = result.folder;
      return result;
    });
    const conversationId = newId("cv");
    const log = new WorldChatStore(conversationDir(w.worldDir, conversationId));
    await log.create(conversationId, AT);
    await log.append({ type: "conversation.created", title: "Archive", entryContext: { kind: "world" } }, { at: AT });
    const action = await w.internal["conversationActionLifecycle"](w.store).prepare({
      conversationId, turnId: newId("turn"), worldId: WORLD_ID, actionKind: "world-chat-world-archive",
      targets: [{ kind: "world", id: WORLD_ID }],
      payload: { kind: "world-chat-world-archive", worldId: WORLD_ID, action: { kind: "world-archive", checkReceiptIds: [newId("check")] } },
      baseObservations: [{ requirement: "world-metadata", target: WORLD_ID, revisionOrDigest: worldMetadataFence(w.store.getBundle()), complete: true }],
      createdAt: AT,
    });
    const seq = foldConversation(conversationId, AT, (await log.read()).events).view.seq;
    await log.append({ type: "action.decision-recorded", actionId: action.actionId, decision: {
      requestId: ulid(), decision: "approve", actorId: LOCAL_ACTOR_ID, expectedConversationSeq: seq,
      expectedStatus: "pending", decidedAt: AT,
    } }, { at: AT });
    await w.internal["recoverWorldChat"](w.store);
    assert.ok(archivedFolder, "restart recovery executes the approved archive");
    const movedLog = new WorldChatStore(conversationDir(archivedFolder, conversationId));
    const settled = foldConversation(conversationId, AT, (await movedLog.read()).events).view.actions[0]!;
    assert.equal(settled.status, "completed");
    assert.equal(settled.receipt?.kind, "world-archive");
    assert.equal(w.provider.openStore(), null);
    await assert.rejects(readFile(join(w.worldDir, ".conversations", conversationId, "events.jsonl")), { code: "ENOENT" });
  });

  for (const outcome of ["succeeded", "failed", "cancelled"] as const) {
    it(`settles a live ${outcome} Bench generation even when it finishes during approval`, async () => {
      const w = await setup();
      const sessionId = newId("sess");
      const opened = await openBenchSession(w.worldDir, () => AT, {
        sessionId, initial: { mode: "image", brief: "Ledger studies" }, defaultModel: { provider: "fal", model: "flux" },
      });
      assert.ok(opened);
      const conversationId = newId("cv");
      const log = new WorldChatStore(conversationDir(w.worldDir, conversationId));
      await log.create(conversationId, AT);
      await log.append({ type: "conversation.created", title: "Bench", entryContext: { kind: "world" } }, { at: AT });
      await w.internal.dispatch({ kind: "world-chat-open", worldId: WORLD_ID, conversationId });
      const body: ArkeGenerationBody = {
        family: "generation", medium: "image", purpose: "Bench exploration", prompt: "Ledger studies",
        references: [], provider: "fal", model: "flux", quantity: 1, output: "Immutable Bench take",
        cost: "$0.0100 estimated", quoteDigest: `sha256:${"b".repeat(64)}`, quoteExpiresAt: "2026-09-04T12:15:00.000Z",
        estimatedMicroUsd: 10_000, currency: "USD", estimateMayVary: true,
      };
      let dispatched = 0;
      const adapters = worldChatActionAdapters(w.store, w.gate, () => AT, {
        getJobs: () => [], getGenerationRouteRows: () => [], quoteBenchGeneration: async () => ({ authorityRevision: 7, body }),
        dispatchBenchGeneration: async (_action, actionId) => {
          dispatched++;
          const takeId = newId("tk");
          await opened.store.append({ type: "takes-reserved", takes: [{
            id: takeId, n: 1, requestId: actionId, createdAt: AT, request: {
              mode: "image", brief: "Ledger studies", references: [], keyframes: [], provider: "fal", model: "flux",
              params: { kind: "image", count: 1, aspect: "16:9" },
            },
          }] });
          await w.internal["refreshBench"](WORLD_ID, sessionId);
          if (outcome === "succeeded") {
            await opened.store.append({ type: "take-completed", takeId, completedAt: AT,
              media: { file: "take.png", hash: "sha256:deadbeefdeadbeef" }, cost: { estimatedMicroUsd: 10_000, actualMicroUsd: 12_000 } });
          } else {
            await opened.store.append({ type: "take-status", takeId, status: outcome });
          }
          await w.internal["refreshBench"](WORLD_ID, sessionId);
          return { status: "queued" };
        },
      });
      const lifecycle = new ConversationActionLifecycle({ worldPath: w.worldDir, worldId: WORLD_ID, adapters, now: () => AT });
      const action = await lifecycle.prepare({
        conversationId, turnId: newId("turn"), worldId: WORLD_ID, actionKind: "world-chat-bench-generation",
        targets: [{ kind: "bench-session", id: sessionId }],
        payload: { kind: "world-chat-bench-generation", worldId: WORLD_ID, action: {
          kind: "bench-generation", sessionId, composer: { mode: "image", provider: "fal", model: "flux",
            params: { kind: "image", aspect: "16:9", count: 1 }, brief: "Ledger studies" }, checkReceiptIds: [newId("check")],
        } },
        baseObservations: [{ requirement: "jobs", target: WORLD_ID, revisionOrDigest: jobsFence([], WORLD_ID), complete: true },
          { requirement: "generation-routes", target: WORLD_ID, revisionOrDigest: productionReadFence([]), complete: true },
          { requirement: "bench", target: sessionId, revisionOrDigest: productionReadFence(benchReadRows(w.worldDir, sessionId)), complete: true }], createdAt: AT,
      });
      const seq = foldConversation(conversationId, AT, (await log.read()).events).view.seq;
      await lifecycle.decide({ kind: "conversation-action-decide", worldId: WORLD_ID, conversationId,
        actionId: action.actionId, requestId: ulid(), decision: "approve", expectedConversationSeq: seq, expectedStatus: "pending" });
      while (w.internal["backgroundWork"].size > 0) await Promise.all(w.internal["backgroundWork"]);
      const settled = foldConversation(conversationId, AT, (await log.read()).events).view.actions[0]!;
      assert.equal(dispatched, 1);
      assert.equal(settled.status, outcome === "succeeded" ? "completed" : outcome);
      assert.equal(w.coordinator.getState().worldChat?.actions[0]?.status, settled.status);
      if (outcome === "succeeded") {
        assert.equal(settled.receipt?.generation?.completed, 1);
        assert.equal(settled.receipt?.generation?.actualMicroUsd, 12_000);
      }
      assert.ok((await opened.store.fold())!.takes.every((take) => take.disposition === "open"));
    });
  }

  for (const boundary of ["stage", "accept"] as const) {
    it(`refuses a concurrent art-direction change at master-look ${boundary}`, async (t) => {
      const w = await setup();
      t.mock.method(w.provider, "gate", () => w.gate);
      await w.store.ownedWrite(async () => {
        await mkdir(join(w.worldDir, "incoming/master-look"), { recursive: true });
        await writeFile(join(w.worldDir, "incoming/master-look/candidate.png"), Buffer.from([137, 80, 78, 71]));
      });
      const direction = w.store.getBundle().artDirection;
      const changeDirection = async () => {
        const raw = await readFile(join(w.worldDir, ART_DIRECTION_PATH), "utf8").catch(() => null);
        await w.store.commit({ kind: "art-direction", source: "concurrent-editor", files: [{
          path: ART_DIRECTION_PATH, action: raw === null ? "create" : "replace", baseHash: raw === null ? null : sha256(raw),
          content: JSON.stringify({
            ...(raw === null ? { version: 1, history: [], audio: direction.audio, failureModes: direction.failureModes } : JSON.parse(raw)),
            description: "Concurrent description", acceptedAt: AT,
          }),
        }] });
      };
      if (boundary === "stage") {
        const stage = w.gate.stageArtDirectionChange.bind(w.gate);
        t.mock.method(w.gate, "stageArtDirectionChange", async (...args: Parameters<typeof stage>) => {
          await changeDirection();
          return stage(...args);
        });
      } else {
        const accept = w.gate.accept.bind(w.gate);
        t.mock.method(w.gate, "accept", async (...args: Parameters<typeof accept>) => {
          await changeDirection();
          return accept(...args);
        });
      }
      await assert.rejects(w.internal["useMasterLookForConversationAction"](w.store, 1, {
        source: "world-chat:test", requestId: newId("act"),
        precondition: () => w.store.getBundle().artDirection.description === direction.description ? null : "The world look changed.",
      }), WorldStateStaleError);
      assert.equal(w.store.getBundle().artDirection.description, "Concurrent description");
      assert.equal(w.store.getBundle().artDirection.masterLook, direction.masterLook);
    });
  }

  for (const decision of ["accept", "reject"] as const) {
    it(`settles the conversation immediately when the Timeline chooses ${decision}`, async () => {
      const w = await setup();
      const timeline = await assembleStory(w.store, "saltlight");
      const clips = orderedTrackClips(timeline.tracks[0]!);
      const conversationId = newId("cv");
      const log = new WorldChatStore(conversationDir(w.worldDir, conversationId));
      await log.create(conversationId, AT);
      await log.append({ type: "conversation.created", title: "Timeline", entryContext: { kind: "production", productionId: "saltlight" } }, { at: AT });
      const lifecycle = new ConversationActionLifecycle({ worldPath: w.worldDir, worldId: WORLD_ID, adapters: worldChatActionAdapters(w.store, w.gate, () => AT), now: () => AT });
      const production = w.store.getBundle().productions.find((candidate) => candidate.meta.id === "saltlight")!;
      const action = await lifecycle.prepare({
        conversationId, turnId: newId("turn"), worldId: WORLD_ID, productionId: "saltlight", actionKind: "world-chat-editor-request",
        targets: [{ kind: "timeline", id: "saltlight", label: "Timeline" }],
        payload: { kind: "world-chat-editor-request", worldId: WORLD_ID, productionId: "saltlight", request: {
          summary: "Move the second shot earlier", commands: [{ kind: "move-adjacent", clipId: clips[1]!.id, direction: "earlier" }],
        } },
        baseObservations: [{ requirement: "timeline", target: "saltlight", revisionOrDigest: timelineFence(production, w.store.getBundle().artifacts), complete: true }], createdAt: AT,
      });
      await w.internal.dispatch({ kind: "world-chat-open", worldId: WORLD_ID, conversationId });
      await w.internal.dispatch({ kind: "editor-request-decide", worldId: WORLD_ID, productionId: "saltlight", requestId: action.authority.id, decision });
      const view = foldConversation(conversationId, AT, (await log.read()).events).view;
      assert.equal(view.actions[0]!.status, decision.endsWith("accept") ? "completed" : "cancelled");
      assert.notEqual(view.deletionBlock, "pending-actions");
      assert.equal(w.coordinator.getState().worldChat?.actions[0]!.status, view.actions[0]!.status);
    });
  }

  it("keeps actionable preflight export failures", async () => {
    const w = await setup();
    await w.internal.dispatch({ kind: "export-cut", worldId: WORLD_ID, productionId: "saltlight", preset: "review-cut", timelineRevision: null });
    const failure = w.events.find((event) => event.type === "export.progress" && event.status === "failed");
    assert.ok(failure?.type === "export.progress");
    assert.match(failure.error!, /export needs ffmpeg/);
  });

  it("refuses a foreign master before starting a legacy spine export (#895)", async () => {
    let encoded = false;
    const w = await setup({ slateFont: "unused.ttf", async run() { encoded = true; } });
    const artifact = w.store.getBundle().artifacts.find(a => a.kind === "audio")!;
    await setOwner(w.store, artifact, "another-production");
    const path = "productions/saltlight/spine.json";
    const before = await readFile(join(w.worldDir, path), "utf8").catch(() => null);
    await w.store.commit({ kind: "test-spine", source: "test", files: [{ path, action: before === null ? "create" : "replace", baseHash: before === null ? null : sha256(before),
      content: JSON.stringify({ schemaVersion: 1, revision: 1, trackArtifactId: artifact.id, markers: [], anchors: {}, updatedAt: AT }) + "\n",
    }] });
    await w.internal.dispatch({ kind: "export-cut", worldId: WORLD_ID, productionId: "saltlight", preset: "review-cut", timelineRevision: null });
    const failure = w.events.find(event => event.type === "export.progress" && event.status === "failed");
    assert.ok(failure?.type === "export.progress");
    assert.match(failure.error!, /Master track cites .*belongs to another production.*Import the file/);
    assert.equal(encoded, false);
  });

  it("still reports an invalid editor-request file through the Timeline refusal", async () => {
    const w = await setup();
    await writeFile(join(w.worldDir, "productions/saltlight/editor-requests.json"), "{broken");
    await w.internal.dispatch({ kind: "editor-request-decide", worldId: WORLD_ID, productionId: "saltlight", requestId: "req_01ARZ3NDEKTSV4RRFFQ69G5FAV", decision: "accept" });
    const refusal = w.events.find((event) => event.type === "timeline.command-refused");
    assert.ok(refusal?.type === "timeline.command-refused");
    assert.match(refusal.reason, /editor-requests.json is invalid/);
  });
});

it("a passage keep that throws is refused out loud, so a screen waiting on it can let go (codex on PR 1232)", async () => {
  const w = await setup();
  await w.coordinator.openWorld(WORLD_ID);
  const THROWS_ID = newId("pr");
  Object.assign(w.gate, { updatePassage: async () => { throw new Error("the staged chapter could not be parsed"); } });
  await w.internal.dispatch({
    kind: "proposal-update-passage", worldId: WORLD_ID, requestId: "req-throws", proposalId: THROWS_ID,
    path: "productions/the-ledger-of-nights/chapters/01-neap.md", before: "a", after: "b", kept: [0], expectedDraftRevision: 1,
  });
  const blocked = w.events.find((event) => event.type === "proposal.blocked" && event.proposalId === THROWS_ID);
  assert.ok(blocked, "a refusal is emitted rather than nothing");
  assert.equal((blocked as { reason?: string }).reason, "invalid");
  assert.doesNotMatch(JSON.stringify(blocked), /could not be parsed/, "the thrown message is not relayed");
});

it("a chat line the coordinator will not take is answered for its request, so a screen holding it can say so (PR 1232)", async () => {
  const w = await setup();
  await w.coordinator.openWorld(WORLD_ID);
  await w.internal.dispatch({
    kind: "world-chat-send", worldId: WORLD_ID, requestId: "req-nowhere", conversationId: newId("cv") as never,
    text: "Tighten this", attachmentIds: [],
  });
  const answer = w.events.find((event) => event.type === "world-chat.send-result" && event.requestId === "req-nowhere");
  assert.ok(answer, "the send is answered");
  assert.equal((answer as { admitted?: boolean }).admitted, false, "a conversation that is not there takes nothing");
  assert.equal((answer as { detail?: string }).detail, "conversation gone", "and says so, for the line it gives back (issue 3442)");
});

it("a line refused before it becomes a turn is answered with what refused it (issue 3442)", async () => {
  const w = await setup();
  await w.coordinator.openWorld(WORLD_ID);
  // Each way a line is refused: by the admission gate, by the runner before it appends, by a throw.
  const outcomes: Array<() => Promise<unknown>> = [
    async () => ({ refused: "messages are queued" }),
    async () => ({ completion: Promise.resolve({ status: "unavailable", reason: "Arke is already working on this conversation.", refusal: "a reply is running" }), naming: null }),
    async () => ({ completion: Promise.resolve({ status: "failed", reason: "a model failure before admission" }), naming: null }),
    async () => { throw new Error("the log could not be read"); },
  ];
  let next = 0;
  Object.assign(w.coordinator, {
    conversationAuthoring: () => ({ send: () => outcomes[next++]!() }),
    refreshConversations: async () => {},
    openWorldChat: async () => {},
  });
  const send = (requestId: string, worldId: string = WORLD_ID) => w.internal.dispatch({
    kind: "world-chat-send", worldId: worldId as never, requestId, conversationId: newId("cv") as never, text: "Tighten this", attachmentIds: [],
  }).catch(() => {});
  for (const requestId of ["req-queued", "req-busy", "req-failed", "req-threw"]) await send(requestId);
  await send("req-elsewhere", "01J8F3K2QW9VZX4N7M0RTYB6ZZ");
  await w.internal.dispatch({ kind: "world-chat-send-status", worldId: WORLD_ID, requestId: "req-lost", conversationId: newId("cv") as never });
  await new Promise((resolve) => setImmediate(resolve));
  const answer = (requestId: string) => w.events.filter((event) => event.type === "world-chat.send-result" && event.requestId === requestId)
    .map((event) => ({ admitted: (event as { admitted: boolean }).admitted, detail: (event as { detail?: string }).detail }));
  assert.deepEqual(answer("req-queued"), [{ admitted: false, detail: "messages are queued" }]);
  assert.deepEqual(answer("req-busy"), [{ admitted: false, detail: "a reply is running" }]);
  assert.deepEqual(answer("req-failed"), [{ admitted: false, detail: "not taken" }], "an outcome with no label is still said");
  assert.deepEqual(answer("req-threw"), [{ admitted: false, detail: "not taken" }]);
  assert.deepEqual(answer("req-elsewhere"), [{ admitted: false, detail: "world closed" }]);
  assert.deepEqual(answer("req-lost"), [{ admitted: false, detail: "not received" }], "a line this coordinator never had");
});

it("a chat line sent again under the same request is not a second turn (codex on PR 1232)", async () => {
  const w = await setup();
  await w.coordinator.openWorld(WORLD_ID);
  // A window lost its answer to a dropped connection and sends again while the first is still
  // being taken, then again once it was.
  let sends = 0;
  let admit!: (turnId: string) => void;
  let finish!: () => void;
  const completion = new Promise<void>((resolve) => { finish = resolve; });
  Object.assign(w.coordinator, {
    conversationAuthoring: () => ({
      send: async (_msg: unknown, onAdmitted: (turnId: string) => void) => {
        sends += 1;
        admit = onAdmitted;
        return { completion, naming: null };
      },
    }),
    refreshConversations: async () => {},
    openWorldChat: async () => {},
    refreshWorldSnapshot: async () => {},
  });
  const send = () => w.internal.dispatch({
    kind: "world-chat-send", worldId: WORLD_ID, requestId: "req-again", conversationId: newId("cv") as never,
    text: "Tighten this", attachmentIds: [],
  });
  const first = send();
  await new Promise((resolve) => setImmediate(resolve));
  await send();
  assert.equal(sends, 1, "still being taken: the first's answer is the second's too");
  admit("turn_again");
  finish();
  await first;
  await send();
  assert.equal(sends, 1, "taken: not said twice");
  const answers = w.events.filter((event) => event.type === "world-chat.send-result" && event.requestId === "req-again");
  assert.deepEqual(answers.map((event) => (event as { admitted: boolean }).admitted), [true, true], "answered as taken each time it was asked after");
  // Asked where it stands after a rejoin: taken; and one never sent is not known to be taken.
  const status = (requestId: string) => w.internal.dispatch({ kind: "world-chat-send-status", worldId: WORLD_ID, requestId, conversationId: newId("cv") as never });
  await status("req-again");
  await status("req-never");
  const answered = (requestId: string) => w.events.filter((event) => event.type === "world-chat.send-result" && event.requestId === requestId).map((event) => (event as { admitted: boolean }).admitted);
  assert.deepEqual(answered("req-again"), [true, true, true]);
  assert.deepEqual(answered("req-never"), [false]);
  // Each answer names the turn the line became, so a screen can find its own line (codex on PR 1232).
  const turns = w.events.filter((event) => event.type === "world-chat.send-result" && event.requestId === "req-again").map((event) => (event as { turnId?: string }).turnId);
  assert.deepEqual(turns, ["turn_again", "turn_again", "turn_again"]);
});

it("an accept refused because the draft moved on says so, rather than offering a rebase (codex on PR 1232)", async (t) => {
  const w = await setup();
  await w.coordinator.openWorld(WORLD_ID);
  const MOVED_ID = newId("pr");
  const STALE_ID = newId("pr");
  // Another window kept part of the draft first: the gate refuses the fenced accept for that.
  // The other is the world moving under it — and the draft moving on only after the gate let go
  // must not turn that into the first kind (codex on PR 1232).
  const engine = w.coordinator["engine"];
  Object.assign(engine.proposals, {
    accept: async (_context: unknown, _world: string, proposalId: string) => ({
      value: proposalId === MOVED_ID
        ? { status: "stale", stalePaths: ["x.md"], detail: DRAFT_CHANGED_DETAIL }
        : { status: "stale", stalePaths: ["x.md"] },
    }),
  });
  t.mock.method(ProposalManager.prototype, "readManifest", async () => ({ draftRevision: 3 }));
  await w.internal.dispatch({ kind: "proposal-accept", worldId: WORLD_ID, proposalId: MOVED_ID, expectedDraftRevision: 2 });
  await w.internal.dispatch({ kind: "proposal-accept", worldId: WORLD_ID, proposalId: STALE_ID, expectedDraftRevision: 2 });
  const reason = (id: string) => (w.events.find((event) => event.type === "proposal.blocked" && event.proposalId === id) as { reason?: string } | undefined)?.reason;
  assert.equal(reason(MOVED_ID), "draft-changed");
  assert.equal(reason(STALE_ID), "stale", "told by what the gate said, not by the proposal read afterwards");
});

it("a conversation made again under the same request is the same conversation (codex on PR 1232)", async () => {
  const w = await setup();
  await w.coordinator.openWorld(WORLD_ID);
  const store = w.provider.openStore()!;
  const before = (await discoverConversations(store.dir)).summaries.length;
  // A window lost the answer to its create and makes it again while the first is still being made,
  // then once more after it was.
  const create = () => w.internal.dispatch({ kind: "world-chat-create", worldId: WORLD_ID, title: "Tighten this", requestId: "req-create-once" });
  await Promise.all([create(), create()]);
  await create();
  assert.equal((await discoverConversations(store.dir)).summaries.length, before + 1, "one conversation, however many times it was asked for");
  const answers = w.events.filter((event): event is Extract<DomainEvent, { type: "world-chat.create-result" }> => event.type === "world-chat.create-result" && event.requestId === "req-create-once");
  assert.equal(answers.length, 3); assert.equal(new Set(answers.map(event => event.conversationId)).size, 1);
  assert.ok(answers.every(event => event.worldId === WORLD_ID && event.conversationId));
  await w.internal.dispatch({ kind: "world-chat-create", worldId: "01J8F3K2QW9VZX4N7M0RTYB6R1", title: "Wrong world", requestId: "wrong-world" });
  const refused = w.events.find(event => event.type === "world-chat.create-result" && event.requestId === "wrong-world");
  assert.ok(refused?.type === "world-chat.create-result" && refused.detail && !refused.conversationId);
});

it("an accept that throws is answered by what became of the proposal (codex on PR 1232)", async (t) => {
  const w = await setup();
  await w.coordinator.openWorld(WORLD_ID);
  const STANDING_ID = newId("pr");
  const GONE_ID = newId("pr");
  const UNKNOWN_ID = newId("pr");
  const SETTLED_ID = newId("pr");
  const engine = w.coordinator["engine"];
  Object.assign(engine.proposals, { accept: async () => { throw new Error("the manifest could not be read"); } });
  // Still standing, gone (landed, or discarded by another window first), unreadable, or landed
  // with its tombstone written and its manifest left behind a busy handle.
  t.mock.method(ProposalManager.prototype, "landed", async (proposalId: string) => proposalId === SETTLED_ID);
  t.mock.method(ProposalManager.prototype, "readManifest", async (proposalId: string) => {
    if (proposalId === STANDING_ID || proposalId === SETTLED_ID) return { draftRevision: 1 };
    if (proposalId === GONE_ID) throw Object.assign(new Error("gone"), { code: "ENOENT" });
    throw Object.assign(new Error("denied"), { code: "EACCES" });
  });
  const accept = (proposalId: string, requestId: string) =>
    w.internal.dispatch({ kind: "proposal-accept", worldId: WORLD_ID, proposalId, expectedDraftRevision: 1, requestId });
  await accept(STANDING_ID, "req-standing");
  await accept(GONE_ID, "req-gone");
  await accept(UNKNOWN_ID, "req-unknown");
  await accept(SETTLED_ID, "req-settled");
  const blocked = (proposalId: string) => w.events.find((event) => event.type === "proposal.blocked" && event.proposalId === proposalId) as
    { reason?: string; requestId?: string; detail?: string } | undefined;
  assert.equal(blocked(STANDING_ID)?.reason, "invalid");
  assert.equal(blocked(STANDING_ID)?.requestId, "req-standing", "the refusal names the request it answers");
  assert.match(blocked(STANDING_ID)?.detail ?? "", /still stands/);
  assert.doesNotMatch(JSON.stringify(blocked(STANDING_ID)), /manifest could not be read/, "what failed is not relayed");
  // Retired by this accept or discarded by another window first: the gate cannot say which.
  assert.equal(blocked(GONE_ID)?.requestId, "req-gone");
  assert.match(blocked(GONE_ID)?.detail ?? "", /no longer open/, "gone is not said to be unwritten");
  assert.equal(w.events.some((event) => event.type === "proposal.resolved" && event.proposalId === GONE_ID), false, "nor to have landed");
  assert.equal(blocked(UNKNOWN_ID)?.requestId, "req-unknown");
  assert.match(blocked(UNKNOWN_ID)?.detail ?? "", /not known/, "and when nobody can tell, it says so");
  assert.equal(blocked(SETTLED_ID), undefined, "a tombstone is a landing, whatever is still on disk");
  assert.ok(w.events.some((event) => event.type === "proposal.resolved" && event.proposalId === SETTLED_ID && event.outcome === "accepted"));
});
