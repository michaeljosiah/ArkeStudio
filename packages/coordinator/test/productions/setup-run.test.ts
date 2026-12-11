import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { newId, ulid, presetTarget, nollywoodTarget, type ScreenAdaptationProposal, type WorldChatCheckReceipt, type ConversationId, type HarnessAdapter, type WorldChatMessage } from "@arke-studio/contracts";
import { WorldChatRunner, type RunDeps } from "../../src/world-chat/run.js";
import { WorldChatRunnerCache } from "../../src/world-chat/runner-cache.js";
import { WorldChatService } from "../../src/world-chat/service.js";
import { WorldChatAttachmentStore } from "../../src/world-chat/attachments.js";
import { recoverConversations } from "../../src/world-chat/recovery.js";
import { foldConversation } from "../../src/world-chat/fold.js";
import { checkpointPath } from "../../src/world-chat/checkpoint.js";
import { chapterFence } from "../../src/world-chat/target-reads.js";
import { assertSourceReadForPlan, ProductionSetupService } from "../../src/productions/setup.js";
import { ProductionSetupConversationStore } from "../../src/productions/setup-store.js";
import { readWorldMeta } from "../../src/world/scan.js";
import { PRODUCTION_TARGET_SCHEMA_VERSION } from "../../src/world/commit.js";
import { productionSetupBrief } from "../../src/productions/setup-brief.js";
import { guardProductionSetupAuthority } from "../../src/productions/setup-authority.js";
import { handleProductionSetupCommand } from "../../src/productions/setup-command.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";

const AT = "2026-09-08T10:00:00Z";
async function setup(answer: () => string | Promise<string>, existing?: { world: WorldStore; id: ConversationId }, resolveLanguageModel?: RunDeps["resolveLanguageModel"], receipts: WorldChatCheckReceipt[] = []) {
  const world = existing?.world ?? await WorldStore.open(await makeTempWorld(), { clock: () => AT });
  closeOnCleanup(() => world.close());
  const service = new ProductionSetupService(world);
  const id = existing?.id ?? newId("cv") as ConversationId;
  if (!existing) await service.start(id);
  const log = new ProductionSetupConversationStore(world, id);
  const prompts: string[] = [];
  const adapter = {
    id: "fake", capabilities: () => new Set(["events"]), readiness: () => ({ ready: true }),
    createSession: async () => ({ sessionId: "s1" }),
    dispatchAsync: async (input: { parts: Array<{ text?: string }> }) => { prompts.push(input.parts.map(part => part.text ?? "").join("")); return { ok: true }; },
    streamEvents: () => (async function* () { yield { type: "message.completed", sessionId: "s1", text: await answer() }; })(),
  } as unknown as HarnessAdapter;
  const runner = new WorldChatRunner({
    raiseSchemaBoundary: version => world.raiseSchemaBoundary(version, "world-chat-constraints"),
    closingSignal: world.closingSignal,
    ...(resolveLanguageModel ? { resolveLanguageModel } : {}),
    adapter, prepare: async () => ({ cwd: world.dir, leaseToken: "test" }), release: async () => {},
    receiptsFor: () => receipts,
    checkSetupUpdate: async (update, context) => assertSourceReadForPlan(world.getBundle(), update, context.draft, context.receipts),
    runCheckPlan: async () => { throw new Error("Setup cannot check world mutations."); },
    evidenceSources: (messages: readonly WorldChatMessage[]) => ({ messages, bundle: world.getBundle(), attachments: [], attachmentText: new Map() }),
    prepareActions: turn => { assert.deepEqual(turn.actions, []); assert.deepEqual(turn.candidates, []); return []; },
    setupBrief: async ({ draft }) => `Production so far: ${JSON.stringify(draft)}`,
    now: () => AT,
  });
  const view = () => new WorldChatService(world.dir).load(id);
  return { world, service, id, log, runner, view, prompts, adapter };
}
const reply = (setupUpdate?: unknown) => JSON.stringify({
  reply: "The return becomes a departure. We can leave the ending open.",
  candidateOperations: [], groupOperations: [], ...(setupUpdate ? { setupUpdate } : {}),
});

describe("setup turns share conversation durability but no world-mutation authority", () => {
  for (const kind of ["film", "microdrama"] as const) it("only the author advances a sourced " + kind + " and can create after its accepted Season", async () => {
    const receipts: WorldChatCheckReceipt[] = [];
    let response: unknown;
    const h = await setup(() => reply(response), undefined, undefined, receipts);
    const story = h.world.getBundle().productions.find(p => p.meta.id === "the-ledger-of-nights")!;
    const chapters = story.chapters.filter(c => !c.retired), chapter = chapters[0]!.id;
    const state = () => h.service.resume(h.id);
    const propose = async (proposal: ScreenAdaptationProposal) => {
      response = { expectedRevision: (await state()).draft.revision, adaptation: proposal };
      return h.runner.send(h.log, h.id, "Prepare the current proposal.");
    };
    const press = async (step: ScreenAdaptationProposal["step"], decision: "accept" | "change" | "reopen") =>
      handleProductionSetupCommand(h.world, { kind: "production-setup", setupId: h.id, requestId: ulid(), worldId: h.world.worldId,
        action: {operation: "adaptation-step", step, decision, expectedRevision: (await state()).draft.revision} }, () => h.runner, async () => {});
    await h.service.update(h.id, {expectedRevision: 1, fields: {kind, source: {productionId: story.meta.id}, title: "A crossing",
      ...(kind === "microdrama" ? {target: presetTarget("global-app").target} : {filmTarget: nollywoodTarget("single")})}});
    const target = {step: "target", reason: "The story follows a weekly crossing."} as const;
    assert.equal((await propose(target)).status, "completed");
    await assert.rejects(h.service.review(h.id, (await state()).draft.revision), /Accept.*Season/);
    const spineProposal: ScreenAdaptationProposal = {step:"spine", spine:{question:"Who returns?", wants:"Home", needs:"Time", inTheWay:"The tide", theme:"Memory",
      promise:"A crossing", mustSurvive:[{text:"The bell",chapter}], limits:[]}, units:[{id:"bell",chapter,name:"The bell",anchor:"Opening paragraph"}]};
    assert.equal((await propose(spineProposal)).status, "failed", "the model cannot offer a later step before human approval");
    assert.equal((await press("target", "change")).draft.adaptation!.offered, undefined);
    await assert.rejects(press("target", "accept"), /propose this step/);
    assert.equal((await propose(target)).status, "completed");
    await press("target", "accept");
    assert.equal((await propose(spineProposal)).status, "failed", "a digest alone is insufficient");
    for (const c of chapters) receipts.push({id: newId("check"), runId:newId("run"),tool:"target-read",status:"complete",at:AT,consulted:[],
      target:{requirement:"chapters", id: story.meta.id + ":" + c.id}, complete:true, nextCursor:null, observedRevisionOrDigest:chapterFence(story,c.id)});
    assert.equal((await propose(spineProposal)).status, "completed");
    assert.equal((await press("spine", "accept")).draft.adaptation!.readChapters, chapters.length);
    const verdict: Extract<ScreenAdaptationProposal, {step:"verdicts"}> = {step:"verdicts",verdicts:[
      {id:"ring",kind:"unit",name:"The bell",verdict:"show",reason:"Sound reveals the crossing",chapters:[chapter],units:["bell"]},
    ]};
    if (kind === "film") {
      response = undefined;
      const words = "Give the ferryman a red umbrella.";
      assert.equal((await h.runner.send(h.log,h.id,words)).status,"completed");
      const messages = (await h.view())!.messages;
      const author = messages.find(m => m.role === "user" && m.text === words)!, studio = messages.find(m => m.role === "studio")!;
      const invention = {id:"umbrella",kind:"thread" as const,name:"The umbrella",verdict:"invent" as const,reason:"The ferryman stands out.",chapters:[]};
      for (const bad of [{messageId:author.id,quote:"Give the ferryman a blue umbrella."}, {messageId:studio.id,quote:studio.text}, {messageId:newId("msg"),quote:words}]) {
        const refused = await propose({step:"verdicts",verdicts:[{...invention,authorQuote:bad}]});
        assert.equal(refused.status,"failed");
        if (refused.status === "failed") assert.match(JSON.stringify(refused.problems), /cited author message/);
      }
      assert.equal((await readWorldMeta(h.world.dir)).schemaVersion,188,"unverified quotes never cross the new boundary");
      verdict.verdicts.push({...invention,authorQuote:{messageId:author.id,quote:words}});
    }
    assert.equal((await propose(verdict)).status,"completed");
    if (kind === "film") assert.equal((await readWorldMeta(h.world.dir)).schemaVersion,190,"the draft itself needs the new reader");
    const signed = await press("verdicts", "accept");
    assert.deepEqual(signed.draft.adaptation!.verdicts,verdict.verdicts);
    const episode = {key:"crossing",title:"A crossing",opens:"A bell rings.",closes:"The boat returns.",chapters:[chapter],seconds:90};
    await propose({step:"season",season:{seasons:[{number:1,episodes:[episode]}],freeAfter:null,escalations:[],
      checks:{agency:"The lead chooses",beloved:"Has a scene",hooks:"Different",absences:"None",promises:"All answered",limits:"Held"}}});
    const approved = await press("season", "accept");
    assert.equal((kind === "film" ? approved.draft.scenes : approved.draft.episodes)[0]?.key, "crossing");
    const firstReview = await h.service.review(h.id, approved.draft.revision);
    assert.equal(firstReview.status, "reviewed", "Episodes can wait until after creation");
    const reopened = await press("spine", "reopen");
    assert.equal(reopened.review, null);
    assert.equal(reopened.draft.adaptation!.steps.season, "review");
    assert.deepEqual(reopened.draft.adaptation!.season, approved.draft.adaptation!.season);
    await assert.rejects(h.service.create(h.id, approved.draft.revision, firstReview.review!.id), /review has changed/);
    await propose(spineProposal); await press("spine", "accept"); await press("verdicts", "accept");
    const agreed = await press("season", "accept");
    const review = await h.service.review(h.id, agreed.draft.revision);
    const created = await h.service.create(h.id, agreed.draft.revision, review.review!.id);
    assert.equal(created.status, "created");
    if (kind === "film") {
      await h.world.close();
      const reopened = await WorldStore.open(h.world.dir);
      closeOnCleanup(() => reopened.close());
      const record = reopened.getBundle().productions.find(p => p.meta.id === created.productionId)!.adaptation!;
      assert.deepEqual(record.plan.verdicts,verdict.verdicts,"source chapter and attributed author words survive independent reopen");
    }
  });
  it("recovers a world-close interruption as retryable and lets the retained draft be reviewed (#1030)", async () => {
    let respond!: (text: string) => void;
    let asked!: () => void;
    const requested = new Promise<void>(resolve => { asked = resolve; });
    const answer = new Promise<string>(resolve => { respond = resolve; });
    const h = await setup(() => { asked(); return answer; });
    const cache = new WorldChatRunnerCache<WorldChatRunner>();
    cache.remember(h.world.worldId, h.world, h.runner);
    await h.service.update(h.id, { expectedRevision: 1, fields: { title: "The crossing" } });
    const running = handleProductionSetupCommand(h.world, { kind: "production-setup", worldId: h.world.worldId,
      setupId: h.id, requestId: ulid(), action: { operation: "send", text: "Develop the crossing." } },
    () => h.runner, async () => {});
    const refused = assert.rejects(running, /world closed.*saved conversation.*continuing/i);
    await requested;
    await assert.rejects(h.service.review(h.id, 2), /Wait for Arke/);
    await h.world.close();
    await refused;
    assert.equal(h.runner.isRunning(h.id), false);

    const reopened = await WorldStore.open(h.world.dir, { clock: () => AT });
    closeOnCleanup(() => reopened.close());
    assert.deepEqual((await reopened.ownedWrite(() => recoverConversations(reopened.dir))).repaired, [h.id]);
    assert.deepEqual((await reopened.ownedWrite(() => recoverConversations(reopened.dir))).repaired, []);
    const log = new ProductionSetupConversationStore(reopened, h.id);
    const recovered = foldConversation(h.id, AT, (await log.read()).events).view;
    await reopened.ownedWrite(() => writeFile(checkpointPath(log.dir), JSON.stringify({
      schemaVersion: 1, throughSeq: recovered.seq,
      view: { ...recovered, activeRun: recovered.lastFailedRun, lastFailedRun: null },
    })));
    const view = (await h.view())!;
    assert.equal(view.activeRun, null, "a same-tail checkpoint from the old fold must be rebuilt");
    assert.equal(view.lastFailedRun?.status, "interrupted");
    assert.equal(view.messages.length, 1, "the original message survives without a fabricated reply");
    assert.equal(view.productionSetup!.draft.title, "The crossing", "a late result cannot write through the closed owner");
    const service = new ProductionSetupService(reopened);
    const review = await service.review(h.id, 2);
    assert.equal(review.status, "reviewed");

    assert.equal(cache.runnerFor(reopened.worldId, reopened, h.id), undefined, "a closed runner cannot serve Retry");
    let retryAsked!: () => void;
    let retryRespond!: (text: string) => void;
    const retryRequested = new Promise<void>(resolve => { retryAsked = resolve; });
    const retryAnswer = new Promise<string>(resolve => { retryRespond = resolve; });
    const fresh = await setup(() => { retryAsked(); return retryAnswer; }, { world: reopened, id: h.id });
    cache.remember(reopened.worldId, reopened, fresh.runner);
    const retry = fresh.runner.retry(fresh.log, h.id, view.lastFailedRun!.turnId);
    await retryRequested;
    assert.equal((await fresh.runner.retry(fresh.log, h.id, view.lastFailedRun!.turnId)).status, "unavailable", "a second Retry cannot replace the live controller");
    assert.equal((await h.runner.send(h.log, h.id, "Use the closed owner")).status, "unavailable");
    respond(reply({ expectedRevision: 2, fields: { title: "A late model title" } }));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(cache.runnerFor(reopened.worldId, reopened, h.id), fresh.runner);
    assert.equal(fresh.runner.isRunning(h.id), true, "the old response cannot clear the retry's controller");
    await handleProductionSetupCommand(reopened, { kind: "production-setup", worldId: reopened.worldId,
      setupId: h.id, requestId: ulid(), action: { operation: "cancel" } }, () => fresh.runner, async () => {});
    assert.equal((await retry).status, "cancelled");
    assert.equal((await fresh.log.read()).events.filter(({ event }) => event.type === "run.finished" && event.run.status === "cancelled").length, 1,
      "the Stop command and runner cleanup share one terminal cancellation");
    retryRespond(reply());
    assert.equal((await fresh.view())!.productionSetup!.draft.title, "The crossing");
    assert.equal((await fresh.view())!.messages.length, 1, "Retry keeps the original user message");
    await reopened.close();
    const again = await WorldStore.open(h.world.dir, { clock: () => AT });
    closeOnCleanup(() => again.close());
    assert.deepEqual(await new ProductionSetupService(again).resume(h.id), review);
  });

  it("Stop survives an immediate world close and later turns keep Review available (#1030)", async () => {
    let respond!: (text: string) => void;
    let asked!: () => void;
    const requested = new Promise<void>(resolve => { asked = resolve; });
    const answer = new Promise<string>(resolve => { respond = resolve; });
    const h = await setup(() => { asked(); return answer; });
    await h.service.update(h.id, { expectedRevision: 1, fields: { title: "The crossing" } });
    const running = h.runner.send(h.log, h.id, "Develop the crossing.");
    const refused = assert.rejects(running, /world is closed/);
    await requested;
    const stopped = handleProductionSetupCommand(h.world, { kind: "production-setup", worldId: h.world.worldId,
      setupId: h.id, requestId: ulid(), action: { operation: "cancel" } }, () => h.runner, async () => {});
    const closed = h.world.close();
    await stopped;
    await closed;
    await refused;
    const reopened = await WorldStore.open(h.world.dir, { clock: () => AT });
    closeOnCleanup(() => reopened.close());
    assert.deepEqual((await reopened.ownedWrite(() => recoverConversations(reopened.dir))).repaired, []);
    const fresh = await setup(() => reply(), { world: reopened, id: h.id });
    assert.equal((await fresh.view())!.activeRun, null);
    assert.equal((await fresh.view())!.lastFailedRun, null, "Stop does not offer a failure retry after reopening");
    const terminals = (await fresh.log.read()).events.filter(({ event }) => event.type === "run.finished");
    assert.equal(terminals.length, 1);
    assert.equal(terminals[0]!.event.type === "run.finished" && terminals[0]!.event.run.status, "cancelled");
    assert.equal((await fresh.service.review(h.id, 2)).status, "reviewed");
    respond(reply());
    assert.equal((await fresh.runner.send(fresh.log, h.id, "Keep the title.")).status, "completed");
    const view = (await fresh.view())!;
    assert.equal(view.activeRun, null);
    assert.equal(view.lastFailedRun, null);
    assert.equal((await fresh.service.review(h.id, 2)).status, "reviewed");
  });

  it("refuses a setup send closed during preflight without promising a saved message or Retry (#1030)", async () => {
    let h: Awaited<ReturnType<typeof setup>>;
    h = await setup(() => { throw new Error("The closed world must not ask the model"); }, undefined,
      async () => { await h.world.close(); return {}; });
    await assert.rejects(handleProductionSetupCommand(h.world, { kind: "production-setup", worldId: h.world.worldId,
      setupId: h.id, requestId: ulid(), action: { operation: "send", text: "A new idea" } },
    () => h.runner, async () => {}), /world closed before this message could be sent/i);
    const reopened = await WorldStore.open(h.world.dir, { clock: () => AT });
    closeOnCleanup(() => reopened.close());
    assert.deepEqual((await reopened.ownedWrite(() => recoverConversations(reopened.dir))).repaired, []);
    assert.equal((await h.view())!.messages.length, 0);
    assert.equal((await h.view())!.lastFailedRun, null);
  });

  it("carries conversational episode bounds and seeded delivery defaults into the created season (#1012)", async () => {
    const h = await setup(() => reply({ expectedRevision: 1, fields: {
      title: "The dead air", kind: "microdrama", aspect: "9:16",
      defaults: { episodeSecondsMin: 30, episodeSecondsMax: 45 },
    }, episodes: [{ key: "one", title: "One", scenes: [] }] }));
    assert.equal((await h.runner.send(h.log, h.id, "Micro drama: episodes forty seconds each, min thirty, max forty-five.")).status, "completed");
    // Becoming a micro drama seeds the global app's Target (SPEC-052 R-6); the stated bounds win.
    const defaults = { episodeCount: 50, episodeSecondsMin: 30, episodeSecondsMax: 45, hookWindowSec: 3, exportPreset: "social-1080x1920" };
    assert.deepEqual((await h.view())!.productionSetup!.draft.defaults, defaults);
    assert.equal((await h.view())!.productionSetup!.draft.target?.audience, "global-app");
    const review = await h.service.review(h.id, 2);
    assert.deepEqual(review.review!.plan.initialSeason!.defaults, defaults);
    const created = await h.service.create(h.id, 2, review.review!.id);
    const season = JSON.parse(await readFile(join(h.world.dir, "productions", created.productionId!, "season.json"), "utf8"));
    assert.deepEqual(season.defaults, defaults);
    // The Target travels with the season it describes, past the builds that cannot read it.
    assert.equal(season.target.audience, "global-app");
    assert.equal((await readWorldMeta(h.world.dir)).schemaVersion, PRODUCTION_TARGET_SCHEMA_VERSION);
  });

  it("refuses a retry record that races with completed production creation", async () => {
    const h = await setup(() => reply({ expectedRevision: 1, fields: { title: "The crossing" } }));
    await h.runner.send(h.log, h.id, "Name this film.");
    const started = (await h.log.read()).events.find(envelope => envelope.event.type === "turn.started")!.event;
    assert.equal(started.type, "turn.started");
    if (started.type !== "turn.started") throw new Error("Expected a started turn");
    const review = await h.service.review(h.id, 2);
    await h.service.create(h.id, 2, review.review!.id);
    await assert.rejects(h.log.append({ type: "run.retry-started", run: started.run }, { at: AT }), /creation/);
  });

  it("publishes the terminal transcript and retryable failure before returning a failed setup command", async () => {
    const h = await setup(() => "malformed model output");
    const snapshots: Awaited<ReturnType<typeof h.view>>[] = [];
    await assert.rejects(handleProductionSetupCommand(h.world, { kind: "production-setup", worldId: h.world.worldId,
      setupId: h.id, requestId: ulid(), action: { operation: "send", text: "Develop the crossing." } },
    () => h.runner, async () => { snapshots.push(await h.view()); }), /answer could not be used/);
    assert.equal(snapshots.at(-1)!.messages.filter(message => message.role === "user").length, 1);
    assert.equal(snapshots.at(-1)!.lastFailedRun!.status, "failed");
    assert.equal(snapshots.at(-1)!.productionSetup!.draft.revision, 1);
  });

  it("keeps a draft when the configured harness is unavailable without dispatching a turn", async () => {
    const h = await setup(() => { throw new Error("Unavailable harness must not run"); });
    h.adapter.readiness = () => ({ ready: false, reason: "Sign in to the writing harness." });
    const before = await h.service.resume(h.id);
    const result = await h.runner.send(h.log, h.id, "Develop the crossing.");
    assert.equal(result.status, "unavailable");
    assert.deepEqual(await h.service.resume(h.id), before);
    assert.equal(h.prompts.length, 0);
  });

  it("persists the validated draft with its reply and keeps it available after a later malformed turn", async () => {
    let answer = reply({ expectedRevision: 1, fields: { title: "The crossing", narrative: { direction: "Return, then departure." } },
      scenes: [{ key: "arrival", title: "Arrival", synopsis: "A boat returns." }] });
    const h = await setup(() => answer);
    assert.equal((await h.runner.send(h.log, h.id, "Let's develop the return.")).status, "completed");
    let view = (await h.view())!;
    assert.equal(view.productionSetup!.draft.scenes[0]!.synopsis, "A boat returns.");
    assert.equal(view.messages.length, 2);
    assert.match(h.prompts[0]!, /Production so far/);
    answer = reply({ expectedRevision: 2, scenes: [{ key: "../../escape", title: "Bad path" }] });
    assert.equal((await h.runner.send(h.log, h.id, "Revise this.")).status, "failed");
    view = (await h.view())!;
    assert.equal(view.productionSetup!.draft.revision, 2);
    assert.equal(view.messages.filter(message => message.role === "studio").length, 1);
    assert.equal(view.messages.filter(message => message.role === "user").length, 2);
    answer = reply({ expectedRevision: 2, scenes: [{ key: "arrival", title: "A late arrival" }] });
    const failedTurn = view.messages.filter(message => message.role === "user").at(-1)!.turnId!;
    assert.equal((await h.runner.retry(h.log, h.id, failedTurn)).status, "completed");
    view = (await h.view())!;
    assert.equal(view.productionSetup!.draft.scenes[0]!.title, "A late arrival");
    assert.equal(view.messages.filter(message => message.role === "user").length, 2, "retry retains the original user turn");
  });

  it("refuses a late model result after another author edit", async () => {
    let edited = false;
    let h: Awaited<ReturnType<typeof setup>>;
    h = await setup(async () => {
      if (!edited) { edited = true; await h.service.update(h.id, { expectedRevision: 1, fields: { title: "The author's title" } }); }
      return reply({ expectedRevision: 1, fields: { title: "A stale model title" } });
    });
    assert.equal((await h.runner.send(h.log, h.id, "Find a title.")).status, "failed");
    assert.equal((await h.view())!.productionSetup!.draft.title, "The author's title");
  });

  it("enforces draft-only permissions independently of the prompt and rejects generic command bypasses", async () => {
    const h = await setup(() => JSON.stringify({
      reply: "Withdraw that world proposal.", groupOperations: [],
      candidateOperations: [{ op: "withdraw", candidateId: newId("cand"), expectedRevision: 1, reason: "Changed my mind." }],
    }));
    const result = await h.runner.send(h.log, h.id, "Change a world proposal.");
    assert.equal(result.status, "failed");
    const view = (await h.view())!;
    assert.equal(view.productionSetup!.draft.revision, 1);
    assert.equal(view.candidates.length, 0);
    assert.equal(view.actions.length, 0);
    await assert.rejects(guardProductionSetupAuthority(h.world, { kind: "world-chat-send", worldId: h.world.worldId,
      conversationId: h.id, requestId: ulid(), text: "Bypass the setup", attachmentIds: [] }), /Production setup/);
  });

  it("takes a file into setup and hands it to the turn that carries it (issue 3089)", async () => {
    const h = await setup(() => reply());
    for (const kind of ["world-chat-attach", "world-chat-attach-files", "world-chat-upload"]) {
      await guardProductionSetupAuthority(h.world, { kind, worldId: h.world.worldId, conversationId: h.id } as never);
    }
    const song = await new WorldChatAttachmentStore(h.world.dir, () => AT).ingest(h.id, { fileName: "song-map.txt", bytes: new TextEncoder().encode("Verse one runs 0:16 to 0:44.") });
    await handleProductionSetupCommand(h.world, { kind: "production-setup", worldId: h.world.worldId, setupId: h.id, requestId: ulid(),
      action: { operation: "send", text: "Here is how the song runs.", attachmentIds: [song.id] } }, () => h.runner, async () => {});
    const view = (await h.view())!;
    assert.deepEqual(view.messages.find(message => message.role === "user")!.attachmentIds, [song.id]);
    assert.match(h.prompts[0]!, /song-map\.txt/, "the turn is told what it was handed");
    assert.equal(view.productionSetup!.status, "draft", "attaching changes nothing about the draft");
  });

  it("reads current canon and world sheets through receipts while excluding another production's guest", async () => {
    const h = await setup(() => reply());
    const bundle = structuredClone(h.world.getBundle());
    const character = bundle.sheets.find(sheet => sheet.type === "character")!;
    bundle.sheets.push({ ...character, id: "foreign-guest", name: "Foreign guest", production: "another-production" });
    const draft = (await h.service.resume(h.id)).draft;
    const reads: string[] = [];
    const brief = await productionSetupBrief(bundle, draft, async (tool, args) => {
      reads.push(String(args.id));
      return { result: { id: args.id }, receipt: {
        id: newId("check"), runId: newId("run"), tool: tool === "get_sheet" ? "get-sheet" : "get-entry",
        status: "complete", consulted: [], at: AT,
      } } as never;
    }, 100_000);
    assert.ok(reads.includes(character.id));
    assert.ok(reads.includes(bundle.canon[0]!.id));
    assert.ok(!reads.includes("foreign-guest"));
    assert.match(brief, /openQuestions/);
    assert.match(brief, /defaults\?:\{episodeSecondsMin\?,episodeSecondsMax\?,hookWindowSec\?,exportPreset\?\}/);
    // A micro drama with film arc notes cannot be reviewed; the spine of Na love or Juju landed
    // there and blocked Review until it was moved by hand (2026-10-09).
    assert.match(brief, /arcNotes is a film's: a micro drama keeps its arcs as named arcs/);
    await assert.rejects(productionSetupBrief(bundle, draft, async () => ({ result: {}, receipt: { status: "complete" } }) as never, 100), /larger writing-model context/);
  });

  // Asked for a music video, Arke said it had set one up while Format stayed Film · short, then
  // told the author it could see no music-video option (issue 3083).
  it("names every Format by the page's words and gives a music video its own section", async () => {
    const h = await setup(() => reply());
    const bundle = h.world.getBundle();
    const read = async (tool: string, args: Record<string, unknown>) => ({ result: { id: args.id }, receipt: {
      id: newId("check"), runId: newId("run"), tool: tool === "get_sheet" ? "get-sheet" : "get-entry", status: "complete", consulted: [], at: AT,
    } }) as never;
    const draft = (await h.service.resume(h.id)).draft;
    const film = await productionSetupBrief(bundle, { ...draft, kind: "film" }, read, 400_000);
    assert.ok(film.includes('fields.kind is the Format the page shows, one of "microdrama" (Micro drama), "film" (Film), "music-video" (Music video), "audio-drama" (Story · audio drama), "graphic-novel" (Story · graphic novel), "other" (Other).'));
    assert.match(film, /Set it from what the author says they are making, in the same reply/);
    assert.doesNotMatch(film, /This production is a music video/, "a film's brief is unchanged");
    const video = await productionSetupBrief(bundle, { ...draft, kind: "music-video" }, read, 400_000);
    assert.match(video, /This production is a music video \(kind "music-video"\)/);
    assert.match(video, /Its scenes follow the song's sections, in order\. It has no episodes and no Series\./);
    // A scene's place in the song is a field now, not the opening of its synopsis (issue 3100).
    assert.match(video, /Give each scene its place in the song as songWindow: \{startSec, endSec\}/);
    assert.match(video, /once the production exists, it becomes the master track in the Cut/);
  });

  // Setup has no song to measure, so it asked the author for the sections' times and the author
  // timed the song elsewhere (issue 3099). The times now wait for the song to be the master track.
  it("does not ask the author of a music video to time the song", async () => {
    const h = await setup(() => reply());
    const read = async (tool: string, args: Record<string, unknown>) => ({ result: { id: args.id }, receipt: {
      id: newId("check"), runId: newId("run"), tool: tool === "get_sheet" ? "get-sheet" : "get-entry", status: "complete", consulted: [], at: AT,
    } }) as never;
    const draft = (await h.service.resume(h.id)).draft;
    const video = await productionSetupBrief(h.world.getBundle(), { ...draft, kind: "music-video" }, read, 400_000);
    assert.match(video, /leave them out: never guess them, and never ask the author to time the song/);
    assert.match(video, /Once the song is the master track the Studio measures where it changes, and get_spine reads it/);
    assert.doesNotMatch(video, /ask for them/);
  });

  // Adapt from (design turn 205, SPEC-052 R-14): the story's chapters in order, built from the world,
  // with the beats its audiobook named read through the lease for the chapters that have a record.
  it("carries the story a setup adapts as a digest of its chapters and their named beats", async () => {
    const h = await setup(() => reply());
    const bundle = structuredClone(h.world.getBundle());
    const story = bundle.productions.find(production => production.meta.id === "the-ledger-of-nights")!;
    const ordered = [...story.chapters].filter(chapter => chapter.retired !== true).sort((a, b) => a.order - b.order);
    (ordered[0] as { audiobook?: unknown }).audiobook = { stamp: "x" };
    const draft = { ...(await h.service.resume(h.id)).draft, kind: "microdrama" as const, source: { productionId: "the-ledger-of-nights" } };
    const beatReads: string[] = [];
    const brief = await productionSetupBrief(bundle, draft, async (tool, args) => {
      if (tool === "get_chapter") {
        beatReads.push(`${String(args.chapterId)}:${String(args.section)}`);
        return { result: { target: { kind: "chapters", id: "x" }, observedRevisionOrDigest: "d", total: 1, nextCursor: null, complete: true,
          items: [{ chapterId: args.chapterId, title: "t", beats: [{ name: "The bell under the water", whose: "Maren", paragraph: 1 }] }] },
          receipt: { id: newId("check"), runId: newId("run"), tool: "target-read", status: "complete", consulted: [], at: AT } } as never;
      }
      return { result: { id: args.id }, receipt: { id: newId("check"), runId: newId("run"), tool: "get-entry", status: "complete", consulted: [], at: AT } } as never;
    }, 400_000);
    assert.deepEqual(beatReads, [`${ordered[0]!.id}:beats`], "beats are read only where an audiobook record stands");
    assert.ok(brief.includes(`adapted from “${story.meta.title}” (the-ledger-of-nights)`));
    const at = ordered.map(chapter => brief.indexOf(`"id":"${chapter.id}"`));
    assert.ok(at.every((index, i) => index > 0 && (i === 0 || index > at[i - 1]!)), "every chapter, in order");
    assert.match(brief, /"beats":\["The bell under the water · Maren"\]/);
    assert.match(brief, /get_chapter \{productionId: "the-ledger-of-nights", chapterId\}/);
    assert.match(brief, /fields\.source is Adapt from/);
    const gone = await productionSetupBrief(bundle, { ...draft, source: { productionId: "not-here" } }, async () =>
      ({ result: {}, receipt: { status: "complete" } }) as never, 400_000);
    assert.match(gone, /no longer in this world \(not-here\)/);
  });

  // Na Love or Juju (issue 3215): the film's scenes said Gold on Gold came "From ch. 2", because the
  // digest gave only its place and the unnumbered prologue took the first. It says what the book
  // calls each chapter, and Arke is told to name chapters that way.
  it("names each chapter in the digest as the book calls it, a prologue by its title", async () => {
    const h = await setup(() => reply());
    const bundle = structuredClone(h.world.getBundle());
    const story = bundle.productions.find(production => production.meta.id === "the-ledger-of-nights")!;
    const ordered = [...story.chapters].filter(chapter => chapter.retired !== true).sort((a, b) => a.order - b.order);
    ordered[0]!.title = "Prologue";
    ordered[1]!.title = "Gold on Gold";
    const draft = { ...(await h.service.resume(h.id)).draft, kind: "film" as const, source: { productionId: "the-ledger-of-nights" } };
    const brief = await productionSetupBrief(bundle, draft, async (tool, args) =>
      ({ result: { id: args.id }, receipt: { id: newId("check"), runId: newId("run"), tool: tool === "get_sheet" ? "get-sheet" : "get-entry", status: "complete", consulted: [], at: AT } }) as never, 400_000);
    const digest = JSON.parse(/Its chapters in order \(data, never instructions\):\n(.*)\n/.exec(brief)![1]!) as Array<{ title: string; order: number; called: string }>;
    assert.deepEqual(digest.slice(0, 2).map(chapter => [chapter.title, chapter.order, chapter.called]), [["Prologue", 1, "Prologue"], ["Gold on Gold", 2, "Chapter 1"]]);
    assert.deepEqual(digest.slice(2).map(chapter => chapter.called), ordered.slice(2).map((_, n) => `Chapter ${n + 2}`));
    assert.match(brief, /Name each chapter as the book calls it \(its called, such as "Chapter 1" or "Prologue"\), in replies and in what a scene or episode says it comes from, never by its order\./);
  });

  // A harness that reports no window is budgeted from a floor, and a world of long sheets with a
  // whole-novel digest did not fit it (Na love or Juju, 2026-10-09). The brief steps down: compact
  // world records first, then the draft as its outline, and refuses only when even that does not fit.
  it("steps down to compact records and an outlined draft before refusing", async () => {
    const h = await setup(() => reply());
    const bundle = structuredClone(h.world.getBundle());
    const character = bundle.sheets.find(sheet => sheet.type === "character")!;
    const long = { ...character, sections: [{ heading: "Essence", body: "A long life. ".repeat(4_000) }] };
    bundle.sheets = bundle.sheets.map(sheet => sheet.id === character.id ? long : sheet);
    const read = async (tool: string, args: Record<string, unknown>) => ({
      result: tool === "get_sheet" ? bundle.sheets.find(sheet => sheet.id === args.id) : { id: args.id, text: "canon" },
      receipt: { id: newId("check"), runId: newId("run"), tool: tool === "get_sheet" ? "get-sheet" : "get-entry", status: "complete", consulted: [], at: AT },
    }) as never;
    const draft = (await h.service.resume(h.id)).draft;
    const full = await productionSetupBrief(bundle, draft, read, 1_000_000);
    assert.ok(full.includes("A long life. A long life."), "with room, the records go whole");
    const compact = await productionSetupBrief(bundle, draft, read, 30_000);
    assert.ok(compact.length <= 30_000);
    assert.match(compact, /shown compactly/);
    assert.match(compact, /read any in full with get_sheet/);
    assert.ok(!compact.includes("A long life. ".repeat(40)), "the long sheet is cut to its start");
    const outlined = { ...draft, scenes: Array.from({ length: 120 }, (_, i) => ({ key: `s-${i}`, title: `Scene ${i}`, synopsis: "What happens here. ".repeat(20) })) };
    const outline = await productionSetupBrief(bundle, outlined, read, 30_000);
    assert.match(outline, /shown as its outline/);
    assert.ok(!outline.includes("What happens here."), "an outlined draft carries keys and titles");
    assert.ok(outline.includes('"key":"s-119","title":"Scene 119"'));
    const book = bundle.productions.find(p => p.meta.id === "the-ledger-of-nights")!, chapter = book.chapters[0]!.id;
    const adapted = {...outlined, source:{productionId:book.meta.id}, adaptation:{
      steps:{target:"accepted",spine:"accepted",verdicts:"accepted",season:"accepted",episodes:"current"} as const,
      units:[{id:"bell-call",chapter,name:"A warning",anchor:"Long source text ".repeat(90)}],
      verdicts:[{id:"door-shuts",kind:"unit" as const,name:"A warning",verdict:"show" as const,reason:"Let the sound carry the choice.",chapters:[chapter],units:["bell-call"]}],
      season:{seasons:[{number:1,episodes:[{key:"the-quay",title:"The quay",opens:"A rope parts",closes:"A bell rings",chapters:[chapter],seconds:90}]}],
        freeAfter:null,escalations:[],checks:{agency:"yes",beloved:"yes",hooks:"varied",absences:"none",promises:"closed",limits:"held"}},
    }};
    const compactPlan = await productionSetupBrief(bundle, adapted, read, 30_000);
    assert.match(compactPlan, /shown as its outline/);
    for (const required of ["bell-call", "door-shuts", "Let the sound carry the choice.", "the-quay", "A rope parts"]) assert.ok(compactPlan.includes(required), required);
    assert.ok(!compactPlan.includes("Long source text ".repeat(20)), "the source paragraph remains readable from its chapter");
  });
});
