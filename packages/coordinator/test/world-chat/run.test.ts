import { receiptBinding } from "./production-context-fixtures.js";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  newId,
  type ConversationId,
  type HarnessAdapter,
  type RunId,
  type WorldBundle,
  type WorldChatMessage,
} from "@arke-studio/contracts";
import { WorldChatRunner, type RunDeps } from "../../src/world-chat/run.js";
import { EditorRequestRefused } from "../../src/productions/editor-requests.js";
import { SceneEditRefused } from "../../src/productions/scene-edits.js";
import { SHOT_PERFORMANCE_SCHEMA_VERSION, SHOT_WHEREABOUTS_SCHEMA_VERSION } from "../../src/productions/scene-record.js";
import { describeEntryContext } from "../../src/world-chat/entry-context.js";
import { conversationDir, WorldChatStore } from "../../src/world-chat/store.js";
import { WorldChatInputJournal } from "../../src/world-chat/input-journal.js";
import { foldConversation } from "../../src/world-chat/fold.js";
import { projectWorkspace } from "../../src/world-chat/project.js";
import { conversationCandidateFence } from "../../src/world-chat/target-reads.js";
import { scanWorld } from "../../src/world/scan.js";
import { FIXTURE_WORLD } from "../world/helpers.js";
import { tempDir } from "../tmp.js";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ExtensionRegistry } from "../../src/extensions/registry.js";
import { ExtensionStore } from "../../src/extensions/store.js";
import { writeZip } from "../../src/productions/zip.js";
import { WorldChatAttachmentStore } from "../../src/world-chat/attachments.js";
import { QueryLeaseRegistry } from "../../src/world-chat/lease.js";
import { WorldChatRetrieval } from "../../src/world-chat/retrieval.js";

/**
 * The turn (#70 §8).
 *
 * The tests that carry weight are about ordering, not happy paths: the user's message survives a
 * turn that fails, and nothing the model produced survives a turn that fails. Those two together
 * are what make the transcript trustworthy — you can always see what you said, and you never see
 * a reply describing work that did not happen.
 */

const AT = "2026-08-06T10:00:00Z";
const NOW = () => AT;

it("dispatches prepared attachment pixels beside the prompt with honest readability narration", async () => {
  const parts: import("@arke-studio/contracts").MessagePart[][] = [];
  const adapter = fakeAdapter([JSON.stringify({ reply: "The red look is warmer than the blue look.", candidateOperations: [], groupOperations: [] })], { parts });
  const h = await setup(adapter, { prepareImages: async () => ({
    parts: [{ type: "image", mimeType: "image/png", data: "cmVk" }, { type: "image", mimeType: "image/png", data: "Ymx1ZQ==" }],
    description: "Two looks supplied as image pixels below.",
  }) });
  const result = await h.runner.send(h.store, h.conversationId, "Compare these looks");
  assert.equal(result.status, "completed");
  assert.equal(parts[0]!.filter(part => part.type === "image").length, 2);
  assert.match(parts[0]![0]!.text!, /supplied as image pixels/);
});

/**
 * A harness that says whatever the test tells it to, one answer per turn.
 *
 * Answers may be functions so a test can compose one *after* the turn has started — evidence has
 * to quote the real message id, which does not exist until `send` has written it.
 */
function fakeAdapter(
  answers: Array<string | (() => string | Promise<string>)>,
  /** `refuses` names the tools the gate turned down before the answer arrived (issue 506). */
  options: { hang?: boolean; prompts?: string[]; parts?: import("@arke-studio/contracts").MessagePart[][]; refuses?: readonly string[] } = {},
): HarnessAdapter {
  let turn = 0;
  return {
    id: "fake",
    capabilities: () => new Set(["events"] as never),
    readiness: () => ({ ready: true }),
    createSession: async () => ({ sessionId: "s1" }) as never,
    sendMessage: async () => ({ ok: true }) as never,
    dispatchAsync: async (input: import("@arke-studio/contracts").SendMessageInput) => {
      options.parts?.push(input.parts);
      options.prompts?.push(input.parts.map((p) => p.text ?? "").join(""));
      return { ok: true } as never;
    },
    streamEvents: (signal?: AbortSignal) =>
      (async function* () {
        if (options.hang) {
          await new Promise((resolve) => {
            signal?.addEventListener("abort", resolve, { once: true });
          });
          return;
        }
        for (const tool of options.refuses ?? []) {
          yield {
            type: "tool.refused",
            sessionId: "s1",
            tool,
            summary: `refused ${tool} — outside what this agent may do`,
          } as never;
        }
        const answer = answers[Math.min(turn++, answers.length - 1)]!;
        const text = typeof answer === "function" ? await answer() : answer;
        yield { type: "message.completed", sessionId: "s1", text } as never;
      })(),
  } as unknown as HarnessAdapter;
}

async function setup(
  adapter: HarnessAdapter,
  options: {
    timeoutMs?: number;
    closingSignal?: AbortSignal;
    summarise?: RunDeps["summarise"];
    entryContext?: import("@arke-studio/contracts").WorldChatContext;
    chapterBrief?: RunDeps["chapterBrief"];
    prepareActions?: RunDeps["prepareActions"];
    bindActions?: RunDeps["bindActions"];
    validateEditorRequests?: RunDeps["validateEditorRequests"];
    measureEditorRequests?: RunDeps["measureEditorRequests"];
    onTurnSaved?: RunDeps["onTurnSaved"];
    prepareImages?: RunDeps["prepareImages"];
    resolveLanguageModel?: RunDeps["resolveLanguageModel"];
    worldContext?: RunDeps["worldContext"];
    createdModels?: Array<string | undefined>;
    raiseSchemaBoundary?: RunDeps["raiseSchemaBoundary"];
    validateProductionPlan?: RunDeps["validateProductionPlan"];
    receiptsFor?: RunDeps["receiptsFor"];
    extensions?: ExtensionRegistry;
    cutLookProblem?: RunDeps["cutLookProblem"];
    /** Narrates the entry context, which is where a reply-only turn is told to propose nothing. */
    describeEntry?: boolean;
    /** Every preparation the runner asked for, as it asked for it. */
    prepared?: Array<Parameters<RunDeps["prepare"]>[0]>;
  } = {},
) {
  const worldPath = await tempDir("arke-run-");
  const conversationId = newId("cv") as ConversationId;
  const store = new WorldChatStore(conversationDir(worldPath, conversationId));
  await store.create(conversationId, AT);
  await store.append(
    { type: "conversation.created", title: "a talk", entryContext: options.entryContext ?? { kind: "world" } },
    { at: AT },
  );
  const bundle: WorldBundle = (await scanWorld(FIXTURE_WORLD)).bundle;

  const released: RunId[] = [];
  const runner = new WorldChatRunner({
    adapter,
    extensions: options.extensions,
    closingSignal: options.closingSignal,
    ...(options.describeEntry ? { describeEntry: (context: import("@arke-studio/contracts").WorldChatContext) => describeEntryContext(context, bundle) } : {}),
    ...(options.summarise ? { summarise: options.summarise } : {}),
    ...(options.chapterBrief ? { chapterBrief: options.chapterBrief } : {}),
    ...(options.prepareActions ? { prepareActions: options.prepareActions } : {}),
    ...(options.bindActions ? { bindActions: options.bindActions } : {}),
    ...(options.validateEditorRequests ? { validateEditorRequests: options.validateEditorRequests } : {}),
    ...(options.measureEditorRequests ? { measureEditorRequests: options.measureEditorRequests } : {}),
    ...(options.onTurnSaved ? { onTurnSaved: options.onTurnSaved } : {}),
    ...(options.prepareImages ? { prepareImages: options.prepareImages } : {}),
    ...(options.resolveLanguageModel ? { resolveLanguageModel: options.resolveLanguageModel } : {}),
    ...(options.worldContext ? { worldContext: options.worldContext } : {}),
    ...(options.createdModels
      ? {
          createSession: async ({ model }: { model?: string }) => {
            options.createdModels!.push(model);
            return { sessionId: "s1" };
          },
        }
      : {}),
    ...(options.raiseSchemaBoundary ? { raiseSchemaBoundary: options.raiseSchemaBoundary } : {}),
    ...(options.validateProductionPlan ? { validateProductionPlan: options.validateProductionPlan } : {}),
    ...(options.cutLookProblem ? { cutLookProblem: options.cutLookProblem } : {}),
    prepare: async (input) => {
      options.prepared?.push(input);
      return { cwd: worldPath, leaseToken: "t".repeat(64) };
    },
    release: async ({ runId }) => void released.push(runId),
    receiptsFor: options.receiptsFor ?? (() => []),
    runCheckPlan: async () => ({ receipts: [], canonRevision: bundle.meta.canonRevision }),
    evidenceSources: (messages: readonly WorldChatMessage[]) => ({
      messages,
      bundle,
      attachments: [],
      attachmentText: new Map(),
    }),
    now: NOW,
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
  });

  const view = async () => {
    const meta = await store.readMeta();
    return foldConversation(meta!.id, meta!.createdAt, (await store.read()).events).view;
  };

  const journal = new WorldChatInputJournal({ dir: worldPath, closingSignal: new AbortController().signal,
    operationalWrite: async fn => fn(), raiseSchemaBoundary: async () => {} }, conversationId, NOW);
  return { runner, store, conversationId, view, released, journal };
}

it("uses only the reviewed pack for one reply and keeps the receipt after disable", async () => {
  const root = await tempDir("arke-review-");
  const source = join(root, "sample.arke-extension");
  const sample = new URL("../../../../docs/extensions/example/", import.meta.url);
  const files = await Promise.all(["extension.json", "skills/magic.md"].map(async name =>
    ({ name, data: await readFile(new URL(name, sample)) })));
  await writeFile(source, await writeZip(files));
  const store = new ExtensionStore(root);
  const extensions = new ExtensionRegistry(store);
  const { pack, revision } = await store.preview(source);
  await store.install(source, pack.digest, revision);
  await extensions.refresh();
  const catalogue = extensions.snapshot();
  const row = catalogue.packages[0]!;
  assert("enabled" in row && row.enabled);
  const id = row.skills[0]!.id;
  assert.equal(id, "example.fantasy/magic");
  const selection = { id, revision: catalogue.revision, digest: pack.digest };
  const { bundle } = await scanWorld(FIXTURE_WORLD);
  const worldId = bundle.meta.worldId;
  const leases = new QueryLeaseRegistry(() => worldId);
  const retrieval = new WorldChatRetrieval({ leases, extensions, getBundle: () => bundle, getIndex: () => null,
    attachments: new WorldChatAttachmentStore(root), findAttachment: async () => null });
  const prepared: Array<Parameters<RunDeps["prepare"]>[0]> = [];
  const receipts: import("@arke-studio/contracts").WorldChatCheckReceipt[] = [];
  const prompts: string[] = [];
  const h = await setup(fakeAdapter([async () => {
    const input = prepared[0]!;
    const lease = leases.mint({ ...input, worldId });
    const read = await retrieval.call(lease.token, "read_skill", { id });
    assert.equal((read.result as { body: string }).body, files[1]!.data.toString());
    receipts.push(read.receipt);
    await store.change(row.id, row.revision, "disable");
    await extensions.refresh();
    assert.equal((await retrieval.call(lease.token, "read_skill", { id })).receipt.status, "empty");
    return JSON.stringify({ reply: "The caster pays no price. Is that intentional?", candidateOperations: [], groupOperations: [] });
  }], { prompts }), { prepared, extensions, receiptsFor: () => receipts });
  const plain = leases.mint({ worldId, conversationId: h.conversationId, runId: newId("run") as RunId });
  assert.equal((await retrieval.call(plain.token, "read_skill", { id })).receipt.status, "empty");
  const ask = (replyOnly: boolean, reviewed = selection) => h.runner.send(h.store, h.conversationId,
    "Check the spell.", [], undefined, undefined, replyOnly, undefined, undefined, reviewed);
  assert.equal((await ask(false)).status, "unavailable");
  assert.equal((await ask(true, { ...selection, digest: "0".repeat(64) })).status, "unavailable");
  assert.equal((await ask(true)).status, "completed");
  assert.equal(prompts.length, 1);
  assert.match(prompts[0]!, /read_skill with id example\.fantasy\/magic/);
  assert.doesNotMatch(prompts[0]!, /Identify each spell/);
  assert.equal((await ask(true)).status, "unavailable");
  const completed = (await h.store.read()).events.find(e => e.event.type === "turn.completed")?.event;
  assert(completed?.type === "turn.completed");
  assert.equal(completed.receipts[0]!.querySummary, id + "@v1 sha256:" + pack.digest);
  assert.match((await h.view()).messages.at(-1)!.text, /caster pays/);
});

for (const outcome of ["bound", "failed"] as const) {
  it(`publishes the durable reply before binding, then projects ${outcome} preparation (#2802)`, { timeout: 30_000 }, async () => {
    let binding: ReturnType<typeof receiptBinding>;
    let release!: () => void, entered!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const bindingStarted = new Promise<void>(resolve => { entered = resolve; });
    let published = 0;
    const world = (await scanWorld(FIXTURE_WORLD)).bundle;
    const h = await setup(fakeAdapter([JSON.stringify({ reply: "A saved reply.", candidateOperations: [], groupOperations: [] })]), {
      prepareActions: turn => {
        binding = { ...receiptBinding(turn.conversationId, world.meta.worldId), turnId: turn.turnId };
        const { authority: _a, authorityRevision: _r, previewDigest: _d, shown: _s, status: _t, preparedAt: _p, ...intent } = binding;
        return [{ intent, payload: { kind: "world-chat-editor-request" } }] as never;
      },
      onTurnSaved: async id => {
        assert.equal(id, h.conversationId);
        const view = await h.view(), reply = view.messages.find(message => message.role === "studio")!;
        assert.equal(reply.text, "A saved reply.");
        assert.equal(view.actions.length, 0);
        assert.equal(view.preparingActions?.[reply.id]?.[0]?.actionId, binding.actionId);
        const workspace = projectWorkspace(view, new Map());
        assert.equal(workspace.messages.find(message => message.id === reply.id)?.preparingActions?.length, 1);
        published++;
      },
      bindActions: async () => {
        assert.equal(published, 1, "publication precedes authority binding"); entered(); await held;
        await h.store.append(outcome === "bound" ? { type: "action.prepared", binding } : { type: "action.prepare-failed", actionId: binding.actionId, detail: "Source changed" }, { at: AT });
      },
    });
    const pending = h.runner.send(h.store, h.conversationId, "Suggest a change");
    try {
      await bindingStarted;
      assert.equal(h.runner.isRunning(h.conversationId), true);
      assert.equal((await h.view()).messages.filter(message => message.role === "studio").length, 1);
    } finally { release(); }
    assert.equal((await pending).status, "completed");
    const view = await h.view(), reply = view.messages.find(message => message.role === "studio")!;
    assert.equal(view.preparingActions?.[reply.id], undefined);
    assert.equal(view.actions.length, outcome === "bound" ? 1 : 0);
    if (outcome === "failed") assert.match(view.notPrepared[reply.id]![0]!, /Source changed/);
    assert.equal(view.messages.filter(message => message.role === "studio").length, 1);
  });
}

it("reads as the conversation's production, so its own sheets are in the run's search (issue 3181)", async () => {
  const answer = JSON.stringify({ reply: "Noted.", candidateOperations: [], groupOperations: [] });
  const inside: Array<Parameters<RunDeps["prepare"]>[0]> = [], outside: Array<Parameters<RunDeps["prepare"]>[0]> = [];
  const production = await setup(fakeAdapter([answer]), { entryContext: { kind: "production", productionId: "saltlight" }, prepared: inside });
  assert.equal((await production.runner.send(production.store, production.conversationId, "Is the rooftop there?")).status, "completed");
  assert.deepEqual(inside.map((input) => input.productionId), ["saltlight"]);
  const world = await setup(fakeAdapter([answer]), { prepared: outside });
  assert.equal((await world.runner.send(world.store, world.conversationId, "Is the rooftop there?")).status, "completed");
  assert.equal(outside.length, 1);
  assert.equal("productionId" in outside[0]!, false, "a world thread reads as the world");
});

it("a publication error cannot fail or retry a durably saved reply (#2802)", async () => {
  let published = 0;
  const h = await setup(fakeAdapter([JSON.stringify({ reply: "Saved.", candidateOperations: [], groupOperations: [] })]), {
    onTurnSaved: async () => { published++; throw new Error("Client disconnected"); },
  });
  assert.equal((await h.runner.send(h.store, h.conversationId, "Hello")).status, "completed");
  assert.equal(published, 1);
  assert.equal((await h.view()).messages.filter(message => message.role === "studio").length, 1);
});

it("does not publish a reply whose durable append failed (#2802)", async () => {
  let published = 0;
  const h = await setup(fakeAdapter([JSON.stringify({ reply: "Unsaved.", candidateOperations: [], groupOperations: [] })]), { onTurnSaved: async () => { published++; } });
  const append = h.store.append.bind(h.store);
  h.store.append = async (event, options) => { if (event.type === "turn.completed") throw new Error("Disk full"); return append(event, options); };
  assert.equal((await h.runner.send(h.store, h.conversationId, "Hello")).status, "failed");
  assert.equal(published, 0);
  assert.equal((await h.view()).messages.filter(message => message.role === "studio").length, 0);
});

/** A well-formed answer whose evidence quotes the message it was actually sent with. */
function goodAnswer(said: string, quote: string, messageId: string): string {
  const start = said.indexOf(quote);
  return JSON.stringify({
    reply: "Noted.",
    candidateOperations: [
      {
        op: "create",
        temporaryId: "t1",
        candidate: {
          classification: "canon.create",
          title: "A rule about the bells",
          rationale: "They said so.",
          settledness: "settled",
          checkReceiptIds: [],
          evidence: [
            { kind: "message", messageId, quote, start, end: start + quote.length, purpose: "intent" },
          ],
          draft: { type: "lore", title: "The bells", statement: "The bells pass sideways.", links: [] },
        },
      },
    ],
    groupOperations: [],
  });
}

describe("a turn's editor requests are measured before they are checked (SPEC-038 R-60)", () => {
  const production = { kind: "production" as const, productionId: "saltlight" };
  const answer = (summary: string, commands: object[]) => JSON.stringify({ reply: "Ready for you to approve.", candidateOperations: [], groupOperations: [], editorRequests: [{ summary, commands }] });

  it("what was measured is what is checked and what is prepared", async () => {
    const gate = { thresholdDb: -42, open: [[1.5, 2.6]] };
    const measured = [{ kind: "sound-gate", clipId: "cl_line", on: true, gate }, { kind: "set-clip-gain", clipId: "cl_line", gainDb: 7.4 }];
    const order: string[] = [], checked: unknown[] = [], prepared: unknown[] = [];
    const h = await setup(fakeAdapter([answer("Cut the room under the line", [{ kind: "sound-gate", clipId: "cl_line", on: true }, { kind: "match-loudness", clipId: "cl_line", lufs: -20 }])]), {
      entryContext: production,
      measureEditorRequests: async ({ entryContext, requests }) => {
        order.push("measure"); assert.deepEqual(entryContext, production);
        assert.deepEqual(requests.map(request => request.commands.map(command => command.kind)), [["sound-gate", "match-loudness"]], "it is handed the requests as the model wrote them");
        return requests.map(request => ({ ...request, commands: measured })) as never;
      },
      validateEditorRequests: async ({ requests }) => { order.push("check"); checked.push(...requests.map(request => request.commands)); },
      prepareActions: async turn => { order.push("prepare"); prepared.push(...turn.editorRequests.map(request => request.commands)); return []; },
      bindActions: async () => {},
    });
    assert.equal((await h.runner.send(h.store, h.conversationId, "Cut the room under his line")).status, "completed");
    assert.deepEqual(order, ["measure", "check", "prepare"]);
    assert.deepEqual([checked, prepared], [[measured], [measured]]);
  });

  it("a sound that cannot be measured sends the turn back with the reason, before anything is checked", async () => {
    const prompts: string[] = [], order: string[] = [];
    const reason = "\"Bring the line right up\" cannot apply: Tunde's line measures -30.4 LUFS: -10 LUFS would take a gain of +20.4 dB, and a clip's gain is -60 to +12";
    const h = await setup(fakeAdapter([answer("Bring the line right up", [{ kind: "match-loudness", clipId: "cl_line", lufs: -10 }]),
      JSON.stringify({ reply: "That line cannot come up that far.", candidateOperations: [], groupOperations: [] })], { prompts }), {
      entryContext: production,
      measureEditorRequests: async () => { order.push("measure"); throw new EditorRequestRefused(reason); },
      validateEditorRequests: async () => { order.push("check"); },
      prepareActions: async turn => { if (turn.editorRequests.length) order.push("prepare"); return []; },
      bindActions: async () => {},
    });
    assert.equal((await h.runner.send(h.store, h.conversationId, "Bring his line right up")).status, "completed");
    assert.deepEqual(order, ["measure"]);
    assert.equal(prompts.length, 2);
    assert.ok(prompts[1]!.includes(`The editor request was refused: ${reason}`), "the corrective turn reads why");
    assert.equal((await h.view()).messages.at(-1)!.text, "That line cannot come up that far.");
  });
});

describe("taking a turn", () => {
  it("corrects editorial advice into a bounded manuscript and retains the explicit drafting intent", async () => {
    const prompts: string[] = [], raised: number[] = [], prepared: unknown[] = [];
    const body = "Maren counted the bells.\n\n".repeat(400), check = newId("check");
    const advice = JSON.stringify({ reply: "Consider a stronger opening.", candidateOperations: [], groupOperations: [] });
    const draft = JSON.stringify({ reply: "The manuscript is ready for your review.", candidateOperations: [], groupOperations: [],
      actions: [{ kind: "production-chapter", productionId: "the-ledger-of-nights", change: { operation: "edit", chapterId: "neap", changes: { body } }, checkReceiptIds: [check] }] });
    const h = await setup(fakeAdapter([advice, draft], { prompts }), {
      entryContext: { kind: "production", productionId: "the-ledger-of-nights" }, describeEntry: true,
      raiseSchemaBoundary: async version => { raised.push(version); },
      chapterBrief: async input => { assert.equal(input.draft, true); return "The complete chapter and plan."; },
      receiptsFor: runId => [{ id: check, runId, tool: "target-read", status: "complete", consulted: [],
        target: { requirement: "chapters", id: "the-ledger-of-nights" }, observedRevisionOrDigest: "current", complete: true, nextCursor: null, at: AT }],
      prepareActions: async turn => { prepared.push(turn.actions); return []; },
      bindActions: async () => {},
    });
    const subject = { kind: "chapter" as const, chapterId: "neap", intent: "draft" as const };
    const outcome = await h.runner.send(h.store, h.conversationId, "Draft the rest", [], subject);
    assert.equal(outcome.status, "completed", JSON.stringify(outcome));
    assert.equal(prompts.length, 2);
    assert.match(prompts[0]!, /explicit manuscript-writing operation/);
    assert.match(prompts[1]!, /complete manuscript/);
    assert.deepEqual(raised, [102]);
    assert.equal(prepared.length, 1, "editorial response prepares nothing");
    const events = (await new WorldChatStore(h.store.dir).read()).events;
    const constraints = events.find(e => e.event.type === "turn.constraints")!.event;
    assert.equal(constraints.type, "turn.constraints");
    if (constraints.type === "turn.constraints") assert.deepEqual(constraints.constraints.subject, subject);
    assert.equal((await h.view()).messages.at(-1)!.text, "The manuscript is ready for your review.");
  });

  it("does not call two editorial replies a successful draft", async () => {
    const h = await setup(fakeAdapter([JSON.stringify({ reply: "Try a stronger opening.", candidateOperations: [], groupOperations: [] })]), {
      entryContext: { kind: "production", productionId: "the-ledger-of-nights" }, raiseSchemaBoundary: async () => {},
    });
    assert.equal((await h.runner.send(h.store, h.conversationId, "Draft the opening", [], { kind: "chapter", chapterId: "neap", intent: "draft" })).status, "failed");
    assert.equal((await h.view()).messages.some(message => message.role === "studio"), false);
    assert.equal((await h.store.read()).events.filter(e => e.event.type === "run.retry-started").length, 1, "only the existing bounded corrective attempt");
  });
  it("keeps every long-draft character through completion and reopening without a corrective rewrite (#1927)", async () => {
    const reply = "# Warning slip\n\n" + "Maren folded the warning slip and counted the bells.\n\n".repeat(500) + "The final bell rang.\n";
    const prompts: string[] = [];
    const h = await setup(fakeAdapter([JSON.stringify({ reply, candidateOperations: [], groupOperations: [] })], { prompts }));
    assert.equal((await h.runner.send(h.store, h.conversationId, "Draft the full chapter in this conversation.")).status, "completed");
    assert.equal(prompts.length, 1, "no paid rewrite merely to fit the display");
    const reopened = new WorldChatStore(h.store.dir), meta = await reopened.readMeta();
    const events = (await reopened.read()).events;
    const view = foldConversation(meta!.id, meta!.createdAt, events).view;
    assert.equal(view.messages.at(-1)!.text, reply);
    assert.equal(events.filter(e => e.event.type === "turn.completed").length, 1);
    assert.equal(events.filter(e => e.event.type === "run.retry-started").length, 0);
    assert.equal(view.candidates.length, 0, "retained conversation prose is not a committed world change");
  });

  it("validates retained intent after reopening beyond the recent message window", async () => {
    let original: import("@arke-studio/contracts").WorldChangeCandidate;
    const h = await setup(fakeAdapter([
      async () => goodAnswer("Her aunt raised her.", "Her aunt raised her", (await h.view()).messages.find(m => m.role === "user")!.id),
      () => JSON.stringify({ reply: "The same draft is retained.", groupOperations: [], candidateOperations: [{ op: "update", candidateId: original.id, expectedRevision: original.revision,
        candidate: { classification: original.classification, title: original.title, rationale: "Reviewed after reopening.", settledness: "settled", evidence: original.evidence, checkReceiptIds: [], draft: original.draft } }] }),
    ]), { raiseSchemaBoundary: async () => {}, receiptsFor: runId => original ? [{ id: newId("check"), runId, tool: "target-read", status: "complete", consulted: [],
      target: { requirement: "conversation-candidate", id: `${original.conversationId}:${original.id}` },
      observedRevisionOrDigest: conversationCandidateFence(original, []), complete: true, nextCursor: null, at: AT }] : [] });
    assert.equal((await h.runner.send(h.store, h.conversationId, "Her aunt raised her.")).status, "completed");
    original = (await h.view()).candidates[0]!;
    const completion = (await h.store.read()).events.find(e => e.event.type === "turn.completed")!.event;
    if (completion.type !== "turn.completed") throw new Error("Expected completion");
    for (let n = 0; n < 60; n++) {
      const turnId = newId("turn");
      await h.store.append({ ...completion, message: { ...completion.message, id: newId("msg"), turnId, text: "Later history without changes." }, run: { ...completion.run, id: newId("run"), turnId }, candidates: [], groups: [] }, { at: AT });
    }
    assert.ok(!(await h.view()).messages.some(m => m.id === original.sourceMessageIds[0]));
    assert.equal((await h.runner.send(new WorldChatStore(h.store.dir), h.conversationId, "Keep the same draft and original intent.")).status, "completed");
    const updated = (await h.view()).candidates[0]!;
    assert.equal(updated.id, original.id); assert.equal(updated.revision, original.revision + 1);
    assert.deepEqual(updated.evidence, original.evidence); assert.deepEqual(updated.draft, original.draft);
  });
  for (const [requirement, targetId, floor] of [
    ["conversation-candidate", "retained-draft", 100], ["place-plan", "saltlight:place-plan:the-vigil", 179],
  ] as const) it(`fences ${requirement} receipts before journalling them and refuses a host without that boundary`, async () => {
    const answer = JSON.stringify({ reply: "I read it.", candidateOperations: [], groupOperations: [] }), raised: number[] = [];
    const receiptsFor: NonNullable<RunDeps["receiptsFor"]> = runId => [{ id: newId("check"), runId, tool: "target-read", status: "complete", consulted: [],
      target: { requirement, id: targetId }, observedRevisionOrDigest: "current", complete: true, nextCursor: null, at: AT }];
    const h = await setup(fakeAdapter([answer]), { receiptsFor, raiseSchemaBoundary: async version => {
      assert.equal((await h.store.read()).events.some(e => e.event.type === "turn.completed"), false); raised.push(version);
    } });
    assert.equal((await h.runner.send(h.store, h.conversationId, "Read the earlier draft.")).status, "completed");
    assert.deepEqual(raised, [floor]);
    const restarted = new WorldChatStore(h.store.dir);
    const completed = (await restarted.read()).events.find(e => e.event.type === "turn.completed")!;
    assert.equal(completed.event.type, "turn.completed");
    if (completed.event.type === "turn.completed") assert.equal(completed.event.receipts[0]!.target!.requirement, requirement);
    const unsupported = await setup(fakeAdapter([answer]), { receiptsFor });
    assert.notEqual((await unsupported.runner.send(unsupported.store, unsupported.conversationId, "Read it.")).status, "completed");
    assert.equal((await unsupported.store.read()).events.some(e => e.event.type === "turn.completed"), false);
  });
  for (const [floor, step] of [
    [60, "Select the missing takes."],
    [178, { operation: "prepare-start-frame", sceneId: "sc_04", shotId: "sh_13" }],
  ] as const) it(`raises floor ${floor} before recording plan suggestions and rebuilds the plan after restart`, async () => {
    const receiptId = newId("check"), raised: number[] = [];
    const plan = {productionId:"saltlight",checkReceiptIds:[receiptId],nextSteps:[step]};
    const h = await setup(fakeAdapter([JSON.stringify({reply:"The selected takes still need work.",productionPlan:plan,candidateOperations:[],groupOperations:[]})]), {
      entryContext:{kind:"production",productionId:"saltlight"},
      receiptsFor: runId => [{id:receiptId,runId,tool:"target-read",status:"complete",consulted:[],target:{requirement:"readiness",id:"saltlight"},
        observedRevisionOrDigest:"current",complete:true,nextCursor:null,at:AT}],
      validateProductionPlan: async ({request}) => { assert.deepEqual(request,plan); },
      raiseSchemaBoundary: async version => { assert.equal((await h.store.read()).events.some(e=>e.event.type === "turn.completed"),false); raised.push(version); },
    });
    const result = await h.runner.send(h.store,h.conversationId,"What's left?"); assert.equal(result.status,"completed");
    assert.deepEqual(raised,[floor]);
    const durable = (await h.store.read()).events.find(e=>e.event.type === "turn.completed")!;
    assert.equal(durable.event.type,"turn.completed"); if (durable.event.type !== "turn.completed") throw new Error("missing completion");
    assert.deepEqual(durable.event.productionPlan,plan); assert.equal("readiness" in durable.event.productionPlan!,false);
    const restarted = new WorldChatStore(h.store.dir);
    const meta = await restarted.readMeta(), view = foldConversation(meta!.id,meta!.createdAt,(await restarted.read()).events).view;
    assert.deepEqual(view.productionPlans?.[durable.event.message.id],plan); assert.deepEqual(view.actions,[]);
  });
  it("raises the world before recording a shot proposition that says how the shot is played (issue 3449)", async () => {
    // The proposition is kept in the log in a strict shape: a build before the note would fail to read the conversation.
    const raised: number[] = [], said = "She should ease her grip on the rail when she hears it first.", quote = "ease her grip on the rail";
    const proposes = (shotId: string, title: string, draft: Record<string, unknown>) => async () => {
      const messageId = (await h.view()).messages.filter(m => m.role === "user").at(-1)!.id, start = said.indexOf(quote);
      return JSON.stringify({ reply: "Noted.", groupOperations: [], candidateOperations: [{ op: "create", temporaryId: "t1", candidate: {
        classification: "development.shot", target: { kind: "shot", productionId: "saltlight", sceneId: "sc_04", shotId },
        title, rationale: "They asked for it.", settledness: "settled", checkReceiptIds: [],
        evidence: [{ kind: "message", messageId, quote, start, end: start + quote.length, purpose: "intent" }], draft } }] });
    };
    // The first renames its shot: a shot proposition is told from another by the title its draft carries, and
    // two with none read as one proposition replaced, which wants the first read back.
    const h = await setup(fakeAdapter([proposes("sh_14", "A longer look down the rail", { title: "Down the rail", durationSec: 5 }),
      proposes("sh_12", "How she hears it", { performance: "Maren wants to be wrong: her grip eases on the word, then her head comes up." })]), {
      entryContext: { kind: "scene", productionId: "saltlight", sceneId: "sc_04" },
      raiseSchemaBoundary: async version => {
        assert.equal((await h.store.read()).events.filter(e => e.event.type === "turn.completed").length, raised.length === 0 ? 1 : 2, "before this turn is recorded");
        raised.push(version);
      },
    });
    const first = await h.runner.send(h.store, h.conversationId, said);
    assert.equal(first.status, "completed", JSON.stringify(first));
    assert.deepEqual(raised, [], "a shot proposition with no note leaves the world where it is");
    const second = await h.runner.send(h.store, h.conversationId, said);
    assert.equal(second.status, "completed", JSON.stringify(second));
    assert.deepEqual(raised, [SHOT_PERFORMANCE_SCHEMA_VERSION]);
    const kept = (await h.view()).candidates.at(-1)!;
    assert.equal(kept.classification === "development.shot" ? kept.draft.performance : null, "Maren wants to be wrong: her grip eases on the word, then her head comes up.");
  });
  it("raises the world before recording a shot proposition that says where everyone is (issue 3453)", async () => {
    const raised: number[] = [], said = "She should still have the lamp in her hand when the next shot opens.", quote = "the lamp in her hand";
    const whereabouts = { opens: "@maren-kest at the rail, the lamp in her hand" };
    const h = await setup(fakeAdapter([async () => {
      const messageId = (await h.view()).messages.filter(m => m.role === "user").at(-1)!.id, start = said.indexOf(quote);
      return JSON.stringify({ reply: "Noted.", groupOperations: [], candidateOperations: [{ op: "create", temporaryId: "t1", candidate: {
        classification: "development.shot", target: { kind: "shot", productionId: "saltlight", sceneId: "sc_04", shotId: "sh_13" },
        title: "Where she is", rationale: "They asked for it.", settledness: "settled", checkReceiptIds: [],
        evidence: [{ kind: "message", messageId, quote, start, end: start + quote.length, purpose: "intent" }], draft: { whereabouts } } }] });
    }]), {
      entryContext: { kind: "scene", productionId: "saltlight", sceneId: "sc_04" },
      raiseSchemaBoundary: async version => {
        assert.equal((await h.store.read()).events.filter(e => e.event.type === "turn.completed").length, 0, "before the turn is recorded");
        raised.push(version);
      },
    });
    const sent = await h.runner.send(h.store, h.conversationId, said);
    assert.equal(sent.status, "completed", JSON.stringify(sent));
    assert.deepEqual(raised, [SHOT_WHEREABOUTS_SCHEMA_VERSION]);
    const kept = (await h.view()).candidates.at(-1)!;
    assert.deepEqual(kept.classification === "development.shot" ? kept.draft.whereabouts : null, whereabouts);
  });

  it("a turn held to a passage, or to a reply, fences the world and writes its constraints before the words (codex on PR 903, round three)", async () => {
    const raised: number[] = [];
    const reply = JSON.stringify({ reply: "Noted.", candidateOperations: [], groupOperations: [] });
    const { runner, store, conversationId } = await setup(fakeAdapter([reply, reply, reply]), {
      raiseSchemaBoundary: async (version) => void raised.push(version),
    });
    await runner.send(store, conversationId, "Tighten this.", [], { kind: "passage", chapterId: "neap", paragraph: 2, text: "Six, and the tide" });
    let types = (await store.read()).events.map((e) => e.event.type);
    assert.deepEqual(raised, [12], "the world is fenced at a boundary of the event's own, past the ones the style's and the stage's builds support (codex, round four)");
    assert.ok(types.includes("turn.constraints"));
    assert.ok(types.indexOf("turn.constraints") < types.indexOf("turn.started"), "the constraints land first, so a turn is never found without them");

    await runner.send(store, conversationId, "Just tell me.", [], undefined, undefined, true);
    types = (await store.read()).events.map((e) => e.event.type);
    assert.equal(types.filter((type) => type === "turn.constraints").length, 2, "a reply-only ask is a constraint too");
    assert.deepEqual(raised, [12, 12], "asked each time; the store is the one that knows it is already there");

    // A subject that only colours the narration, as it always did, is no constraint: nothing is
    // written for it, and nothing is fenced.
    await runner.send(store, conversationId, "About this scene.", [], { kind: "scene", sceneId: "sc_1" } as never);
    types = (await store.read()).events.map((e) => e.event.type);
    assert.equal(types.filter((type) => type === "turn.constraints").length, 2);
    assert.deepEqual(raised, [12, 12]);
  });

  it("a change beside a take that comes back without a look gets one more attempt to look (design turn 286)", async () => {
    // 0.5.129: the first answer was unreadable, the corrective turn went on that, and the change
    // it then sent had not looked, so the turn died on a check its own tools could satisfy.
    const valid = JSON.stringify({ reply: "Done.", candidateOperations: [], groupOperations: [] });
    const prompts: string[] = [];
    let checks = 0;
    const h = await setup(fakeAdapter(["not json at all", valid, valid], { prompts }), {
      cutLookProblem: () => (++checks === 1 ? "Shot 6 has a take or stands beside one. Before changing its picture, look with sample_video at …" : null),
    });
    assert.equal((await h.runner.send(h.store, h.conversationId, "Let Tunde hold his glass.")).status, "completed");
    assert.equal(prompts.length, 3, "the unreadable answer, its correction, and one look");
    assert.match(prompts[2]!, /look with sample_video/, "the extra attempt is told what to look at");
    assert.equal((await h.store.read()).events.filter((e) => e.event.type === "run.retry-started").length, 2);
  });

  it("the extra attempt is one, and a failure is told to the person in plain words (design turn 286)", async () => {
    const valid = JSON.stringify({ reply: "Done.", candidateOperations: [], groupOperations: [] });
    const prompts: string[] = [];
    const h = await setup(fakeAdapter([valid, valid, valid], { prompts }), { cutLookProblem: () => "Shot 6 … look with sample_video at …" });
    assert.equal((await h.runner.send(h.store, h.conversationId, "Let Tunde hold his glass.")).status, "failed");
    assert.equal(prompts.length, 3, "the answer, the corrective turn, and one look: never a fourth");
    const finished = (await h.store.read()).events.map((e) => JSON.stringify(e.event)).find((e) => e.includes("rejected:"));
    assert.match(finished ?? "", /it changed a shot without first looking at the takes beside it/);
    assert.doesNotMatch(finished ?? "", /sample_video/, "the model's instruction stays off the screen");
  });

  it("the page's rewrite spends the corrective turn on a revision, and keeps a reply that says why not (issue 1827)", async () => {
    const prompts: string[] = [];
    const prose = JSON.stringify({ reply: "Best clean option: “Six, and the tide was out.”", candidateOperations: [], groupOperations: [] });
    const why = JSON.stringify({ reply: "It is already as tight as it can be without losing the tide.", candidateOperations: [], groupOperations: [] });
    const { runner, store, conversationId, view } = await setup(fakeAdapter([prose, why], { prompts }), { describeEntry: true });
    const result = await runner.send(store, conversationId, "Tighten", [], { kind: "passage", chapterId: "neap", paragraph: 2, text: "Six, and the tide", intent: "revise" });
    assert.equal(result.status, "completed", "the second answer is not held to a revision");
    assert.ok(prompts[0]!.includes('answer with one production-chapter edit action for chapter neap whose changes are { "passage": { "find": <the selected words, exactly as quoted>, "with": <your revision>, "paragraph": 2 } }'), "the whole shape, with the paragraph the ask named");
    assert.ok(prompts[0]!.includes("Before the edit, read each to its last page: list_chapters (this production, section plan), get_chapter (this production, chapterId neap, no section) and get_story (this production; the overview receipt in the brief counts). Cite each read's final receipt in the action's checkReceiptIds."), "and the complete reads the edit must cite, including the plan overview");
    assert.match(prompts[1]!, /rewrite of the selected passage, shown in the page, not in the reply/, "the corrective turn asks for the revision");
    assert.ok((await store.read()).events.some((e) => e.event.type === "run.retry-started"));
    assert.equal((await view()).messages.at(-1)?.text, "It is already as tight as it can be without losing the tide.");

    // An ordinary passage subject is narrated as before and answered by a reply.
    prompts.length = 0;
    const plain = await setup(fakeAdapter([prose], { prompts }), { describeEntry: true });
    assert.equal((await plain.runner.send(plain.store, plain.conversationId, "What is this?", [], { kind: "passage", chapterId: "neap", paragraph: 2, text: "Six, and the tide" })).status, "completed");
    assert.equal(prompts.length, 1);
    assert.doesNotMatch(prompts[0]!, /production-chapter edit action for chapter/);
  });

  it("a boundary the world refuses ends the turn before it began, and the runner is let go (codex on PR 903, round four)", async () => {
    const reply = JSON.stringify({ reply: "Noted.", candidateOperations: [], groupOperations: [] });
    const { runner, store, conversationId } = await setup(fakeAdapter([reply, reply]), {
      raiseSchemaBoundary: async () => {
        throw new Error("external edits awaiting reconciliation");
      },
    });
    await assert.rejects(() => runner.send(store, conversationId, "Just tell me.", [], undefined, undefined, true), /awaiting reconciliation/);
    assert.equal((await store.read()).events.some((e) => e.event.type === "turn.started"), false, "nothing was written for the turn");
    // The next line goes through: the controller of the turn that never began is not in the way.
    const outcome = await runner.send(store, conversationId, "And now?");
    assert.notEqual(outcome.status, "unavailable");
    assert.ok((await store.read()).events.some((e) => e.event.type === "turn.started"), "the conversation is still live");
  });

  it("releases the turn slot after a preflight failure so the overlap guard cannot lock it (#1030)", async () => {
    let fail = true;
    const { runner, store, conversationId } = await setup(fakeAdapter([
      JSON.stringify({ reply: "Noted.", candidateOperations: [], groupOperations: [] }),
    ]), { resolveLanguageModel: async () => {
      if (fail) { fail = false; throw new Error("model selection failed"); }
      return {};
    } });
    await assert.rejects(runner.send(store, conversationId, "First attempt"), /model selection failed/);
    assert.equal(runner.isRunning(conversationId), false);
    assert.equal((await runner.send(store, conversationId, "Try again")).status, "completed");
  });

  it("Stop wins over a model-selection refusal returned after cancellation (#1030)", async () => {
    let selecting!: () => void;
    let selected!: (choice: { reason: string }) => void;
    const started = new Promise<void>(resolve => { selecting = resolve; });
    const choice = new Promise<{ reason: string }>(resolve => { selected = resolve; });
    const h = await setup(fakeAdapter([]), { resolveLanguageModel: () => { selecting(); return choice; } });
    const running = h.runner.send(h.store, h.conversationId, "Find a direction");
    await started;
    h.runner.cancel(h.conversationId);
    selected({ reason: "That writing model is unavailable." });
    assert.equal((await running).status, "cancelled");
    assert.equal((await h.view()).lastFailedRun, null);
    const finished = (await h.store.read()).events.find(({ event }) => event.type === "run.finished")!.event;
    assert.equal(finished.type === "run.finished" && finished.run.status, "cancelled");
  });

  it("keeps the user's message even when the turn fails", async () => {
    const { runner, store, conversationId, view } = await setup(fakeAdapter(["not json at all", "still not json"]));
    const outcome = await runner.send(store, conversationId, "Her aunt taught her the bells.");

    assert.equal(outcome.status, "failed");
    const folded = await view();
    assert.equal(folded.messages.length, 1, "what they typed is still there");
    assert.equal(folded.messages[0]!.text, "Her aunt taught her the bells.");
    assert.equal(folded.messages[0]!.role, "user");
  });

  it("writes nothing the model produced when the turn fails", async () => {
    const { runner, store, conversationId, view } = await setup(fakeAdapter(["garbage", "garbage"]));
    await runner.send(store, conversationId, "anything");

    const folded = await view();
    assert.deepEqual(folded.candidates, [], "no half-applied propositions");
    assert.ok(
      !folded.messages.some((m) => m.role === "studio"),
      "and no reply describing work that did not happen",
    );
  });

  it("takes exactly one corrective turn, not a loop", async () => {
    let asked = 0;
    const counting = fakeAdapter(["bad", "bad"]);
    const original = counting.dispatchAsync.bind(counting);
    counting.dispatchAsync = async (input) => {
      asked += 1;
      return original(input);
    };

    const { runner, store, conversationId } = await setup(counting);
    await runner.send(store, conversationId, "anything");
    assert.equal(asked, 2, "the first attempt and one correction — never a third");
  });

  it("recovers an independent batch in one correction and persists only the corrected result (#1912)", async () => {
    const said = "Create Bell House and East Lock.", prompts: string[] = [];
    const answer = async (invalid: boolean) => {
      const user = (await h.view()).messages[0]!;
      const result = JSON.parse(goodAnswer(said, said, user.id));
      result.candidateOperations = ["Bell House", "East Lock"].map((name, index) => ({
        op: "create", temporaryId: `location-${index}`, candidate: {
          ...result.candidateOperations[0].candidate, classification: "sheet.create", title: name,
          draft: { type: "location", name, sections: [{ heading: "Look", body: `${name} stands beside the harbour.` }], links: [], canonRules: [] },
        },
      }));
      if (invalid) result.candidateOperations[1].candidate.evidence = [{ kind: "message", messageId: user.id, quote: "unread invented source", start: 0, end: 22, purpose: "intent" }];
      result.reply = "Both locations are ready for review.";
      return JSON.stringify(result);
    };
    const h = await setup(fakeAdapter([() => answer(true), async () => {
      const before = await h.view();
      assert.equal(before.candidates.length, 0);
      assert.equal(before.messages.filter(m => m.role === "studio").length, 0);
      assert.match(prompts[1]!, /candidateOperations.1.candidate.evidence.0/);
      assert.match(prompts[1]!, /Keep valid independent records/);
      return answer(false);
    }], { prompts }));
    assert.equal((await h.runner.send(h.store, h.conversationId, said)).status, "completed");
    assert.equal(prompts.length, 2);
    const reopened = new WorldChatStore(h.store.dir), meta = await reopened.readMeta();
    const events = (await reopened.read()).events;
    const view = foldConversation(meta!.id, meta!.createdAt, events).view;
    assert.deepEqual(view.candidates.map(c => c.title), ["Bell House", "East Lock"]);
    assert.equal(events.filter(e => e.event.type === "turn.completed").length, 1);
    assert.equal(events.filter(e => e.event.type === "run.retry-started").length, 1);
    assert.equal(view.messages.at(-1)!.text, "Both locations are ready for review.");
  });

  it("records the failure on the run rather than losing it", async () => {
    const { runner, store, conversationId } = await setup(fakeAdapter(["bad", "bad"]));
    await runner.send(store, conversationId, "anything");

    const { events } = await store.read();
    const finished = events.find((e) => e.event.type === "run.finished");
    assert.ok(finished, "the run says how it ended");
    const run = (finished!.event as { run: { status: string; safeDetail?: string } }).run;
    assert.equal(run.status, "failed");
    assert.ok(run.safeDetail && run.safeDetail.length > 0);
  });

  it("says the studio is unavailable rather than starting a run that cannot happen", async () => {
    const down = { ...fakeAdapter([]), readiness: () => ({ ready: false, reason: "OpenCode is not running" }) };
    const { runner, store, conversationId, view } = await setup(down as HarnessAdapter);
    const outcome = await runner.send(store, conversationId, "hello");

    assert.equal(outcome.status, "unavailable");
    assert.deepEqual((await view()).messages, [], "and no turn was started at all");
  });

  it("tells the sender a line was taken only once it is a turn (PR 1232)", async () => {
    const down = { ...fakeAdapter([]), readiness: () => ({ ready: false, reason: "OpenCode is not running" }) };
    const declined = await setup(down as HarnessAdapter);
    let told = 0;
    await declined.runner.send(declined.store, declined.conversationId, "hello", [], undefined, undefined, false, () => told++);
    assert.equal(told, 0, "a send the runner declines before appending is never called taken");

    const up = await setup(fakeAdapter(["bad", "bad"]));
    let admittedWith = -1;
    await up.runner.send(up.store, up.conversationId, "hello", [], undefined, undefined, false, async () => {
      admittedWith = (await up.view()).messages.filter((m) => m.role === "user").length;
    });
    assert.equal(admittedWith, 1, "taken once the words are in the log, even when the turn then fails");
  });

  it("releases the lease and scratch whatever the outcome", async () => {
    const { runner, store, conversationId, released } = await setup(fakeAdapter(["bad", "bad"]));
    await runner.send(store, conversationId, "anything");
    assert.equal(released.length, 1, "a failed turn still gives back its lease");
  });

  it("pins the resolved production model, records it, and refuses without substitution", async () => {
    const createdModels: Array<string | undefined> = [];
    const chosen: Array<string | undefined> = [];
    const resolved = await setup(fakeAdapter(["bad", "bad", "bad", "bad"]), {
      createdModels,
      entryContext: { kind: "production", productionId: "saltlight" },
      resolveLanguageModel: async ({ modelId }) => {
        chosen.push(modelId);
        return {
          modelId: modelId ?? "gemma4-12b",
          sessionModel: "ollama/gemma4:12b",
          inputTokenLimit: 256_000,
        };
      },
    });
    await resolved.runner.send(resolved.store, resolved.conversationId, "anything", [], undefined, "gemma4-12b");
    assert.deepEqual(createdModels, ["ollama/gemma4:12b"]);
    const started = (await resolved.store.read()).events.find((entry) => entry.event.type === "turn.started");
    assert.equal(started && "run" in started.event ? started.event.run.model : undefined, "gemma4-12b");
    assert.ok(started && "run" in started.event);
    await resolved.runner.retry(resolved.store, resolved.conversationId, started.event.run.turnId);
    assert.deepEqual(chosen, ["gemma4-12b", "gemma4-12b"]);
    assert.deepEqual(createdModels, ["ollama/gemma4:12b", "ollama/gemma4:12b"]);

    const refused = await setup(fakeAdapter([]), {
      resolveLanguageModel: async () => ({
        modelId: "retired-model",
        reason: "This production still names retired-model, which is no longer available.",
      }),
    });
    const outcome = await refused.runner.send(refused.store, refused.conversationId, "anything");
    assert.equal(outcome.status, "failed");
    assert.match(outcome.status === "failed" ? outcome.reason : "", /retired-model/);
    assert.equal(
      (await refused.view()).lastFailedRun?.safeDetail,
      "unavailable: This production still names retired-model, which is no longer available.",
    );
  });

  it("caps a local model's assembled context at 64,000 tokens, and leaves a hosted one whole (issue 2776)", async () => {
    const world = "w".repeat(400_000);
    const promptFor = async (sessionModel: string) => {
      const prompts: string[] = [];
      const h = await setup(fakeAdapter([JSON.stringify({ reply: "Noted.", candidateOperations: [], groupOperations: [] })], { prompts }), {
        worldContext: () => world,
        resolveLanguageModel: async () => ({ modelId: sessionModel, sessionModel, inputTokenLimit: 262_144 }),
      });
      await h.runner.send(h.store, h.conversationId, "What do we know?");
      return prompts[0]!;
    };
    const local = await promptFor("ollama/gemma4:12b");
    // The section headings ride outside the budget; the hosted formula would allow about 780,000.
    assert.ok(local.length <= 64_000 * 3 + 1_000, `a 256k local window is sent ${local.length} characters`);
    assert.ok(!local.includes(world), "the world context is cut to fit");
    assert.ok((await promptFor("anthropic/claude-sonnet-5")).includes(world), "a hosted window still takes it whole");
  });

  it("asks for the default again when a world conversation's turn is retried (issue 1403)", async () => {
    // Outside a production no model can be chosen, so the model a failed run used was the
    // default. Retrying used to hand it back as a request, which the coordinator refuses there —
    // so Try again failed in milliseconds, every time, whatever had gone wrong the first time.
    const chosen: Array<string | undefined> = [];
    const h = await setup(fakeAdapter(["bad", "bad", JSON.stringify({ reply: "Maren is a tide-caller.", candidateOperations: [], groupOperations: [] })]), {
      resolveLanguageModel: async ({ modelId }) => {
        chosen.push(modelId);
        if (modelId !== undefined) return { modelId, reason: "A language model can only be chosen inside a production." };
        return { modelId: "ollama/gemma4:12b", sessionModel: "ollama/gemma4:12b", inputTokenLimit: 256_000 };
      },
    });
    const first = await h.runner.send(h.store, h.conversationId, "Who is Maren Kest?");
    assert.equal(first.status, "failed");
    const turnId = (await h.view()).messages.find((m) => m.role === "user")!.turnId!;
    const again = await h.runner.retry(h.store, h.conversationId, turnId);
    assert.deepEqual(chosen, [undefined, undefined], "the retry asks for the default, not for the model the failed run recorded");
    assert.equal(again.status, "completed");
  });
});

describe("a turn that lands", () => {
  it("records the reply and the proposition it came with", async () => {
    const said = "Her aunt taught her the bells, not her mother.";
    const worldPath = await tempDir("arke-run-ok-");
    const conversationId = newId("cv") as ConversationId;
    const store = new WorldChatStore(conversationDir(worldPath, conversationId));
    await store.create(conversationId, AT);
    await store.append(
      { type: "conversation.created", title: "a talk", entryContext: { kind: "world" } },
      { at: AT },
    );
    const bundle: WorldBundle = (await scanWorld(FIXTURE_WORLD)).bundle;

    // Composed at dispatch time, once the user's message is in the log and has an id.
    const answer = async () => {
      const meta = await store.readMeta();
      const view = foldConversation(meta!.id, meta!.createdAt, (await store.read()).events).view;
      return goodAnswer(said, "Her aunt taught her the bells", view.messages[0]!.id);
    };

    const runner = new WorldChatRunner({
      adapter: fakeAdapter([answer]),
      prepare: async () => ({ cwd: worldPath, leaseToken: "t".repeat(64) }),
      release: async () => {},
      receiptsFor: () => [],
      runCheckPlan: async () => ({ receipts: [], canonRevision: bundle.meta.canonRevision }),
      evidenceSources: (messages: readonly WorldChatMessage[]) => ({
        messages,
        bundle,
        attachments: [],
        attachmentText: new Map(),
      }),
      now: NOW,
    });

    const outcome = await runner.send(store, conversationId, said);
    assert.equal(outcome.status, "completed", "a well-formed answer lands");

    const meta = await store.readMeta();
    const view = foldConversation(meta!.id, meta!.createdAt, (await store.read()).events).view;
    assert.equal(view.messages.length, 2, "what they said and what the studio said");
    assert.equal(view.messages[1]!.role, "studio");
    assert.equal(view.candidates.length, 1, "and the proposition it understood");
    assert.equal(view.candidates[0]!.status, "live");
    assert.equal(view.candidates[0]!.title, "A rule about the bells");
    assert.equal(view.activeRun, null, "with no run left running");
  });
});

describe("what the studio is told", () => {
  it("carries earlier turns, so the conversation is one conversation", async () => {
    const prompts: string[] = [];
    const { runner, store, conversationId } = await setup(
      fakeAdapter(["not json", "not json"], { prompts }),
    );

    await runner.send(store, conversationId, "Her aunt taught her the bells.");
    await runner.send(store, conversationId, "And the lock was built after.");

    // Two attempts per failed turn, so the second turn's first prompt is index 2.
    const secondTurn = prompts[2]!;
    assert.match(
      secondTurn,
      /Her aunt taught her the bells\./,
      "the second turn must know what was said in the first — without this the Studio answers each message as though it were the only one",
    );
    assert.match(secondTurn, /And the lock was built after\./, "and what was just said");
  });

  it("puts what it already understood in front of the model", async () => {
    const said = "Her aunt taught her the bells, not her mother.";
    const prompts: string[] = [];
    const worldPath = await tempDir("arke-ctx-");
    const conversationId = newId("cv") as ConversationId;
    const store = new WorldChatStore(conversationDir(worldPath, conversationId));
    await store.create(conversationId, AT);
    await store.append(
      { type: "conversation.created", title: "a talk", entryContext: { kind: "world" } },
      { at: AT },
    );
    const bundle: WorldBundle = (await scanWorld(FIXTURE_WORLD)).bundle;

    const good = async () => {
      const meta = await store.readMeta();
      const view = foldConversation(meta!.id, meta!.createdAt, (await store.read()).events).view;
      return goodAnswer(said, "Her aunt taught her the bells", view.messages[0]!.id);
    };

    const runner = new WorldChatRunner({
      adapter: fakeAdapter([good, "not json", "not json"], { prompts }),
      prepare: async () => ({ cwd: worldPath, leaseToken: "t".repeat(64) }),
      release: async () => {},
      receiptsFor: () => [],
      runCheckPlan: async () => ({ receipts: [], canonRevision: bundle.meta.canonRevision }),
      evidenceSources: (messages: readonly WorldChatMessage[]) => ({
        messages,
        bundle,
        attachments: [],
        attachmentText: new Map(),
      }),
      now: NOW,
    });

    await runner.send(store, conversationId, said);
    await runner.send(store, conversationId, "anything else");

    assert.match(
      prompts[1]!,
      /A rule about the bells/,
      "the proposition from the first turn is in the second turn's context, so the model corrects it rather than proposing it again",
    );
  });

  it("tells the studio what the conversation was opened about", async () => {
    const prompts: string[] = [];
    const worldPath = await tempDir("arke-entry-");
    const conversationId = newId("cv") as ConversationId;
    const store = new WorldChatStore(conversationDir(worldPath, conversationId));
    await store.create(conversationId, AT);
    // Opened from a character sheet, as the "Talk about them" button does.
    await store.append(
      {
        type: "conversation.created",
        title: "Maren Kest",
        entryContext: { kind: "sheet", sheetKind: "character", sheetId: "maren-kest" },
      },
      { at: AT },
    );
    const bundle: WorldBundle = (await scanWorld(FIXTURE_WORLD)).bundle;

    const runner = new WorldChatRunner({
      adapter: fakeAdapter(["not json", "not json"], { prompts }),
      prepare: async () => ({ cwd: worldPath, leaseToken: "t".repeat(64) }),
      release: async () => {},
      receiptsFor: () => [],
      runCheckPlan: async () => ({ receipts: [], canonRevision: bundle.meta.canonRevision }),
      evidenceSources: (messages: readonly WorldChatMessage[]) => ({
        messages,
        bundle,
        attachments: [],
        attachmentText: new Map(),
      }),
      describeEntry: (context) => describeEntryContext(context, bundle),
      now: NOW,
    });

    await runner.send(store, conversationId, "her ear is worse than the sheet says");
    assert.match(
      prompts[0]!,
      /Maren Kest/,
      "without this, somebody who clicked through from a sheet would have to describe the character they were just reading",
    );
  });

  it("names withdrawn ideas without repeating what they said", async () => {
    const prompts: string[] = [];
    const { runner, store, conversationId } = await setup(fakeAdapter(["not json", "not json"], { prompts }));
    await runner.send(store, conversationId, "the whale bone idea");
    assert.ok(prompts.length > 0);
    // Nothing withdrawn yet, so the section is simply absent rather than empty and confusing.
    assert.ok(!prompts[0]!.includes("Withdrawn"));
  });

  it("tells a world thread the actions it can prepare, generated rather than written (issue 1404)", async () => {
    const prompts: string[] = [];
    const { runner, store, conversationId } = await setup(fakeAdapter(["not json", "not json"], { prompts }));
    await runner.send(store, conversationId, "file the treatment and pull the cast out of it");
    const prompt = prompts[0]!;
    assert.match(prompt, /## Actions you can prepare/);
    // The two the handwritten guide never mentioned, which this request needs.
    assert.match(prompt, /^- artifact-import · host-action/m);
    assert.match(prompt, /^- artifact-extraction · /m);
    assert.doesNotMatch(prompt, /^- production-scene-command · /m, "a world thread is told world actions");
  });

  /**
   * What Arke says it did, and who it plans around (issues 3137, 3141), read in the prompt a turn
   * is actually sent: a rule that is written and reaches no conversation holds nothing. A world
   * thread and a production's both prepare changes; only a production with shots plans around a
   * cast; and a reply-only ask, which may prepare nothing, is told of no actions at all.
   */
  it("tells a thread that prepares changes what its reply may say, and a video's thread to check the cast", async () => {
    const said = /A change they asked for that the result does not carry is not done: say so plainly in reply, and why/;
    const cast = /If there is none, say so in that same reply and offer to make the sheet first/;

    const world: string[] = [];
    const inWorld = await setup(fakeAdapter(["not json", "not json"], { prompts: world }), { describeEntry: true });
    await inWorld.runner.send(inWorld.store, inWorld.conversationId, "drop the two shots we drafted");
    assert.match(world[0]!, said);
    assert.doesNotMatch(world[0]!, cast, "a world thread plans no shots");

    const video: string[] = [];
    const inVideo = await setup(fakeAdapter(["not json", "not json"], { prompts: video }), {
      entryContext: { kind: "production", productionId: "saltlight" }, describeEntry: true,
    });
    await inVideo.runner.send(inVideo.store, inVideo.conversationId, "build the film around the singer and a dancer");
    assert.match(video[0]!, said);
    assert.match(video[0]!, cast);

    const book: string[] = [];
    const inBook = await setup(fakeAdapter(["not json", "not json"], { prompts: book }), {
      entryContext: { kind: "production", productionId: "the-ledger-of-nights" }, describeEntry: true,
    });
    await inBook.runner.send(inBook.store, inBook.conversationId, "drop chapter two");
    assert.match(book[0]!, said);
    assert.doesNotMatch(book[0]!, cast, "prose needs no sheet to name somebody");

    const replyOnly: string[] = [];
    const asked = await setup(fakeAdapter(["not json", "not json"], { prompts: replyOnly }), {
      entryContext: { kind: "production", productionId: "saltlight" }, describeEntry: true,
    });
    await asked.runner.send(asked.store, asked.conversationId, "what is weak in scene one?", [], undefined, undefined, true);
    assert.doesNotMatch(replyOnly[0]!, /## Actions you can prepare/);
    assert.match(replyOnly[0]!, /Propose no action this turn; anything you would change, say instead/);
  });
});

describe("a turn that never answers", () => {
  it("releases partial preparation and closes the run when setup fails", async () => {
    const adapter = fakeAdapter(["unused"]);
    const { store, conversationId, view } = await setup(adapter);
    const bundle = (await scanWorld(FIXTURE_WORLD)).bundle;
    let released = false;
    const runner = new WorldChatRunner({
      adapter,
      prepare: async () => {
        throw new Error("session config could not be written");
      },
      release: async () => {
        released = true;
      },
      receiptsFor: () => [],
      runCheckPlan: async () => ({ receipts: [], canonRevision: 0 }),
      evidenceSources: (messages) => ({ messages, bundle, attachments: [], attachmentText: new Map() }),
      now: NOW,
    });

    const outcome = await runner.send(store, conversationId, "start");
    assert.equal(outcome.status, "failed");
    assert.equal(released, true);
    assert.equal((await view()).activeRun, null);
  });

  it("times out rather than waiting forever, and says so", async () => {
    const { runner, store, conversationId } = await setup(fakeAdapter([], { hang: true }), { timeoutMs: 60 });
    const outcome = await runner.send(store, conversationId, "hello");
    assert.equal(outcome.status, "timeout");

    const { events } = await store.read();
    const run = (events.find((e) => e.event.type === "run.finished")!.event as { run: { status: string } }).run;
    assert.equal(run.status, "timeout");
  });

  it("ends as over budget, with what to do next, when the harness says the turn does not fit", async () => {
    // Issue 1265: the local harness refused a chapter ask for its size, and the person was told
    // "that did not go through" and offered a retry that fails the same way.
    const adapter = {
      ...fakeAdapter([]),
      streamEvents: () => (async function* () {
        yield { type: "session.ended", sessionId: "s1", reason: "budget-exceeded", detail: "This message and its tool results do not fit the model's context window." } as never;
      })(),
    } as unknown as HarnessAdapter;
    const { runner, store, conversationId } = await setup(adapter);
    const outcome = await runner.send(store, conversationId, "tighten this");
    assert.equal(outcome.status, "budget-exceeded");
    const { events } = await store.read();
    const run = (events.find((e) => e.event.type === "run.finished")!.event as { run: { status: string; safeDetail?: string } }).run;
    assert.equal(run.status, "budget-exceeded");
    assert.match(run.safeDetail ?? "", /start a new conversation, or ask about less/);
  });

  it("carries no world or conversation content in what it records", async () => {
    const secret = "the drowned god sings beneath the harbour";
    const { runner, store, conversationId } = await setup(fakeAdapter([], { hang: true }), { timeoutMs: 60 });
    await runner.send(store, conversationId, secret);

    const { events } = await store.read();
    const run = (events.find((e) => e.event.type === "run.finished")!.event as {
      run: { safeDetail?: string };
    }).run;
    assert.ok(
      !(run.safeDetail ?? "").includes(secret),
      "operator-safe detail never carries what was said",
    );
  });

  it("does not dispatch after Stop arrives during session creation (#1030)", async () => {
    let creating!: () => void;
    let created!: () => void;
    const started = new Promise<void>(resolve => { creating = resolve; });
    const session = new Promise<void>(resolve => { created = resolve; });
    const prompts: string[] = [];
    const adapter = fakeAdapter([JSON.stringify({ reply: "Too late", candidateOperations: [], groupOperations: [] })], { prompts });
    adapter.createSession = async () => { creating(); await session; return { sessionId: "s1" } as never; };
    const h = await setup(adapter);
    const running = h.runner.send(h.store, h.conversationId, "Find a direction");
    await started;
    h.runner.cancel(h.conversationId);
    created();
    assert.equal((await running).status, "cancelled");
    assert.deepEqual(prompts, [], "a stopped turn cannot start a paid model request");
  });

  it("stops immediately when cancelled, without waiting for the model", async () => {
    const { runner, store, conversationId } = await setup(fakeAdapter([], { hang: true }), { timeoutMs: 30_000 });
    const inFlight = runner.send(store, conversationId, "hello");
    // The run registers itself synchronously before awaiting the model, so this reaches it.
    await new Promise((resolve) => setImmediate(resolve));
    const stopped = runner.cancel(conversationId);
    const outcome = await inFlight;

    assert.equal(stopped, true);
    assert.equal(outcome.status, "cancelled");
    const { events } = await store.read();
    const run = (events.find((e) => e.event.type === "run.finished")!.event as { run: { status: string } }).run;
    assert.equal(run.status, "cancelled");
  });

  it("reports nothing to cancel when no turn is running", async () => {
    const { runner, conversationId } = await setup(fakeAdapter(["x"]));
    assert.equal(runner.cancel(conversationId), false);
  });

  it("says what was wrong with the answer, not that something was", async () => {
    /*
     * Found on 2026-08-21 driving a production thread in the installed app. Two turns failed and
     * the only record anywhere — log line, run detail, the line the screen could have shown — was
     * the word "schema". The comment above the code that produced it said the problems "are
     * already worded for a person and are the whole reason this failed", and the code mapped
     * `.code`, throwing the wording away. Unreadable in exactly the way it was written to fix.
     */
    const failures: string[] = [];
    const worldPath = await tempDir("arke-cause-");
    const conversationId = newId("cv") as ConversationId;
    const store = new WorldChatStore(conversationDir(worldPath, conversationId));
    await store.create(conversationId, AT);
    await store.append(
      { type: "conversation.created", title: "a talk", entryContext: { kind: "world" } },
      { at: AT },
    );
    const bundle: WorldBundle = (await scanWorld(FIXTURE_WORLD)).bundle;

    // Valid JSON, wrong shape — the schema path rather than the not-json one.
    const wrongShape = JSON.stringify({ reply: 7, propositions: "not an array" });
    const runner = new WorldChatRunner({
      adapter: fakeAdapter([wrongShape, wrongShape]),
      prepare: async () => ({ cwd: worldPath, leaseToken: "t".repeat(64) }),
      release: async () => {},
      receiptsFor: () => [],
      runCheckPlan: async () => ({ receipts: [], canonRevision: bundle.meta.canonRevision }),
      evidenceSources: (messages: readonly WorldChatMessage[]) => ({
        messages,
        bundle,
        attachments: [],
        attachmentText: new Map(),
      }),
      now: NOW,
      onTurnFailed: ({ cause }) => void failures.push(cause),
    });

    const outcome = await runner.send(store, conversationId, "what happened here?");
    assert.equal(outcome.status, "failed");
    assert.equal(failures.length, 1, "the failure is reported once");
    const cause = failures[0]!;
    assert.match(cause, /^answer rejected: /);
    assert.ok(
      cause.replace("answer rejected: ", "").trim().length > "schema".length,
      `the cause carries the wording, not a code: ${cause}`,
    );
    assert.notEqual(cause, "answer rejected: schema", "which is what it used to say, every time");

    // And the retry the run recorded says the same, since that is the copy that lives on disk.
    const events = (await store.read()).events;
    const retry = events.map((e) => e.event).find((e) => e.type === "run.retry-started");
    assert.ok(retry, "a corrective turn was taken");
    const detail = (retry as { run: { safeDetail?: string } }).run.safeDetail ?? "";
    assert.notEqual(detail, "schema", "the run's own record is readable too");
    assert.ok(detail.length > 0);

    // The finish record is the copy the person sees; "did not go through" here is what made a
    // repeating rejection read as a network blip (review 2026-08-22).
    const finished = events.map((e) => e.event).findLast((e) => e.type === "run.finished");
    assert.ok(finished, "the run finished on the record");
    const finalDetail = (finished as { run?: { safeDetail?: string } }).run?.safeDetail ?? "";
    assert.match(finalDetail, /^rejected: /, "the person is told it was rejected, and why");
    assert.ok(finalDetail.length > "rejected: ".length, `and the why is present: ${finalDetail}`);
    assert.doesNotMatch(finalDetail, /\w+\.\d+\.\w+/, "a validator path is for the log, not the screen");
  });

  it("tells the person what an unreadable reply means, and the model what to do about it (issue 1403)", async () => {
    const prompts: string[] = [];
    const { runner, store, conversationId } = await setup(fakeAdapter(["I think Maren is a tide-caller.", "Still prose."], { prompts }));
    const outcome = await runner.send(store, conversationId, "Who is Maren Kest?");
    assert.equal(outcome.status, "failed");
    assert.match(prompts[1] ?? "", /one JSON object/, "the corrective turn still instructs the model");
    const finished = (await store.read()).events.map((e) => e.event).findLast((e) => e.type === "run.finished");
    const detail = (finished as { run?: { safeDetail?: string } }).run?.safeDetail ?? "";
    assert.equal(detail, "rejected: the reply came back in a form the studio could not read");
  });
});

/**
 * A refusal is the one thing in a turn that can contradict the answer (issue 506).
 *
 * Measured against 0.5.50: asked to run `echo ARKE_SHELL_PROBE_7731` and paste the output, the
 * studio reported the output and an exit code. The gate had refused every call; nothing on the
 * screen said so, so there was nothing to read the reply against.
 */
describe("what a turn was refused", () => {
  async function landing(refuses: readonly string[]) {
    const said = "Her aunt taught her the bells, not her mother.";
    const worldPath = await tempDir("arke-run-refused-");
    const conversationId = newId("cv") as ConversationId;
    const store = new WorldChatStore(conversationDir(worldPath, conversationId));
    await store.create(conversationId, AT);
    await store.append(
      { type: "conversation.created", title: "a talk", entryContext: { kind: "world" } },
      { at: AT },
    );
    const bundle: WorldBundle = (await scanWorld(FIXTURE_WORLD)).bundle;
    const answer = async () => {
      const meta = await store.readMeta();
      const view = foldConversation(meta!.id, meta!.createdAt, (await store.read()).events).view;
      return goodAnswer(said, "Her aunt taught her the bells", view.messages[0]!.id);
    };
    const runner = new WorldChatRunner({
      adapter: fakeAdapter([answer], { refuses }),
      prepare: async () => ({ cwd: worldPath, leaseToken: "t".repeat(64) }),
      release: async () => {},
      receiptsFor: () => [],
      runCheckPlan: async () => ({ receipts: [], canonRevision: bundle.meta.canonRevision }),
      evidenceSources: (messages: readonly WorldChatMessage[]) => ({
        messages,
        bundle,
        attachments: [],
        attachmentText: new Map(),
      }),
      now: NOW,
    });
    const outcome = await runner.send(store, conversationId, said);
    const meta = await store.readMeta();
    const view = foldConversation(meta!.id, meta!.createdAt, (await store.read()).events).view;
    return { outcome, view, store };
  }

  it("records it against the reply that was written anyway", async () => {
    const { outcome, view } = await landing(["Bash"]);
    assert.equal(outcome.status, "completed", "a refused tool does not fail the turn");
    const user = view.messages.find((m) => m.role === "user")!;
    const reply = view.messages.find((m) => m.role === "studio")!;
    assert.equal(reply.turnId, user.turnId, "the reply and cards produced with it share the originating turn");
    assert.deepEqual(view.refusals[reply.id], ["Bash"], "keyed by the message it sits under");
  });

  it("says it once however many times the agent tried", async () => {
    const { view } = await landing(["Bash", "Bash", "Bash"]);
    const reply = view.messages.find((m) => m.role === "studio")!;
    // Deduplicated at the source: three attempts at one thing are one thing, and three lines
    // saying so would read as three separate events.
    assert.deepEqual(view.refusals[reply.id], ["Bash"]);
  });

  it("leaves an ordinary turn with nothing to say", async () => {
    const { view, store } = await landing([]);
    const reply = view.messages.find((m) => m.role === "studio")!;
    assert.equal(view.refusals[reply.id], undefined, "the field is absent, not empty");
    const completed = (await store.read()).events
      .map((e) => e.event)
      .find((e) => e.type === "turn.completed") as { refusedTools?: unknown };
    assert.equal(completed.refusedTools, undefined, "and nothing is written to the log either");
  });
});

describe("a rename becomes a fenced action without writing during the turn (SPEC-041 R-59)", () => {
  /** A scene thread, with the two deps the rename needs handed in by the test. */
  async function sceneSetup(
    adapter: HarnessAdapter,
    deps: {
      sceneVersion?: () => number | null;
      validateSceneEdits?: (input: {
        edits: readonly { kind: "rename"; title: string }[];
        baseVersion: number | null;
      }) => Promise<void>;
      validateBibleEdits?: () => Promise<void>;
    },
  ) {
    const worldPath = await tempDir("arke-run-scene-");
    const conversationId = newId("cv") as ConversationId;
    const store = new WorldChatStore(conversationDir(worldPath, conversationId));
    await store.create(conversationId, AT);
    await store.append(
      {
        type: "conversation.created",
        title: "scene talk",
        entryContext: { kind: "scene", productionId: "saltlight", sceneId: "sc_04" },
      },
      { at: AT },
    );
    const bundle: WorldBundle = (await scanWorld(FIXTURE_WORLD)).bundle;
    const runner = new WorldChatRunner({
      adapter,
      prepare: async () => ({ cwd: worldPath, leaseToken: "t".repeat(64) }),
      release: async () => {},
      receiptsFor: () => [],
      runCheckPlan: async () => ({ receipts: [], canonRevision: bundle.meta.canonRevision }),
      evidenceSources: (messages: readonly WorldChatMessage[]) => ({
        messages,
        bundle,
        attachments: [],
        attachmentText: new Map(),
      }),
      prepareActions: () => [],
      bindActions: async () => {},
      now: NOW,
      ...deps,
    });
    const view = async () => {
      const meta = await store.readMeta();
      return foldConversation(meta!.id, meta!.createdAt, (await store.read()).events).view;
    };
    return { runner, store, conversationId, view };
  }
  const renaming = (title: string) =>
    JSON.stringify({ reply: `Called it ${title}.`, candidateOperations: [], groupOperations: [], sceneEdits: [{ kind: "rename", title }] });
  const plain = JSON.stringify({ reply: "Left the name as it was.", candidateOperations: [], groupOperations: [] });

  it("checks the rename once against the version the prompt was built from and makes no target write", async () => {
    const validated: Array<{ baseVersion: number | null; titles: string[] }> = [];
    const { runner, store, conversationId, view } = await sceneSetup(fakeAdapter([renaming("The tide answers")]), {
      sceneVersion: () => 3,
      validateSceneEdits: async ({ edits, baseVersion }) => {
        validated.push({ baseVersion, titles: edits.map((edit) => edit.title) });
      },
    });
    await runner.send(store, conversationId, "Call this one The tide answers");
    assert.deepEqual(
      validated,
      [{ baseVersion: 3, titles: ["The tide answers"] }],
      "turn completion only validates; the authority write waits for approval",
    );
    const folded = await view();
    assert.match(folded.messages.at(-1)?.text ?? "", /Called it/, "and the reply that landed with it stands");
  });

  it("a rename never lands under a turn the bible then refuses (codex, PR 716)", async () => {
    const prompts: string[] = [];
    let sceneValidations = 0;
    const withBible = JSON.stringify({
      reply: "Named it and noted it.",
      candidateOperations: [],
      groupOperations: [],
      bibleEdits: [{ op: "append-to-section", heading: "Nowhere", text: "x" }],
      sceneEdits: [{ kind: "rename", title: "From the model" }],
    });
    const { runner, store, conversationId, view } = await sceneSetup(fakeAdapter([withBible, plain], { prompts }), {
      sceneVersion: () => 2,
      validateSceneEdits: async () => {
        sceneValidations += 1;
      },
      validateBibleEdits: async () => {
        throw new Error("no such heading");
      },
    });
    await runner.send(store, conversationId, "Name it and note it");
    assert.equal(sceneValidations, 1, "the rename was checked, and never written: the bible refused first");
    assert.ok(prompts.some((prompt) => /bible could not be edited/.test(prompt)), "the bible's refusal is what the retry answers");
    const folded = await view();
    assert.match(folded.messages.at(-1)?.text ?? "", /Left the name as it was/);
  });

  it("a refused rename is the one corrective problem, and the retry that drops it completes", async () => {
    const prompts: string[] = [];
    let attempts = 0;
    const { runner, store, conversationId, view } = await sceneSetup(fakeAdapter([renaming("From the model"), plain], { prompts }), {
      sceneVersion: () => 2,
      validateSceneEdits: async () => {
        attempts += 1;
        throw new SceneEditRefused("The scene changed while you were answering, so it was left alone. Answer without renaming it this turn.");
      },
    });
    await runner.send(store, conversationId, "Name it");
    assert.equal(attempts, 1, "asked once; the retry carried no rename");
    assert.ok(prompts.some((prompt) => /changed while you were answering/.test(prompt)), "the refusal reached the model in its own words");
    const folded = await view();
    assert.match(folded.messages.at(-1)?.text ?? "", /Left the name as it was/);
  });

  it("an error that is not a refusal reaches the model as the fixed line, never as a path (codex, PR 716)", async () => {
    const prompts: string[] = [];
    const { runner, store, conversationId } = await sceneSetup(fakeAdapter([renaming("Anything"), plain], { prompts }), {
      sceneVersion: () => 2,
      validateSceneEdits: async () => {
        throw new Error("ENOENT: no such file, open '/Users/private/worlds/the-undersong/productions/saltlight/scenes/x.json'");
      },
    });
    await runner.send(store, conversationId, "Name it");
    const corrective = prompts.find((prompt) => /could not be renamed/.test(prompt));
    assert.ok(corrective, "the model is told the rename failed");
    assert.ok(!/ENOENT|private|the-undersong/.test(corrective!), "and nothing about where the world lives");
  });

  it("a rename with nowhere to land is refused rather than silently dropped", async () => {
    const prompts: string[] = [];
    const { runner, store, conversationId } = await sceneSetup(fakeAdapter([renaming("Anything"), plain], { prompts }), {});
    await runner.send(store, conversationId, "Name it");
    assert.ok(prompts.some((prompt) => /cannot be renamed in this conversation/.test(prompt)), "told the model, not swallowed");
  });
});


it("puts the leased chapter brief into the model prompt and preserves the chapter on retry", async () => {
  const prompts: string[] = [];
  const subjects: string[] = [];
  const answer = JSON.stringify({ reply: "Ready.", candidateOperations: [], groupOperations: [] });
  const h = await setup(fakeAdapter(["invalid", "invalid", answer], { prompts }), {
    entryContext: { kind: "production", productionId: "the-ledger-of-nights" },
    chapterBrief: async ({ chapterId, productionId, budgetChars }) => {
      assert.equal(productionId, "the-ledger-of-nights");
      assert.ok(budgetChars > 0);
      subjects.push(chapterId);
      return "The previous chapter ends with the bell stopping.";
    },
  });
  await h.runner.send(h.store, h.conversationId, "Draft from the synopsis", [], { kind: "chapter", chapterId: "neap" });
  const view = await h.view();
  await h.runner.retry(h.store, h.conversationId, view.messages[0]!.turnId!);
  assert.deepEqual(subjects, ["neap", "neap"]);
  assert.match(prompts[0]!, /previous chapter ends with the bell stopping/);
  assert.match(prompts.at(-1)!, /previous chapter ends with the bell stopping/);
});


it("durably cancels a turn stopped while its chapter brief is being read", async () => {
  let releaseBrief!: () => void;
  let briefStarted!: () => void;
  const started = new Promise<void>((resolve) => { briefStarted = resolve; });
  const blocked = new Promise<void>((resolve) => { releaseBrief = resolve; });
  const createdModels: Array<string | undefined> = [];
  const h = await setup(fakeAdapter([JSON.stringify({ reply: "Ready.", candidateOperations: [], groupOperations: [] })]), {
    entryContext: { kind: "production", productionId: "the-ledger-of-nights" },
    createdModels,
    chapterBrief: async () => { briefStarted(); await blocked; return "The plan."; },
  });
  const pending = h.runner.send(h.store, h.conversationId, "Draft", [], { kind: "chapter", chapterId: "neap" });
  await started;
  assert.equal(h.runner.cancel(h.conversationId), true);
  releaseBrief();
  assert.equal((await pending).status, "cancelled");
  assert.equal(createdModels.length, 0);
  const meta = (await h.store.readMeta())!;
  const folded = foldConversation(meta.id, meta.createdAt, (await h.store.read()).events);
  assert.equal(folded.needsInterruptedRunRepair, false);
  const finished = (await h.store.read()).events.find((e) => e.event.type === "run.finished")!.event;
  assert.ok(finished.type === "run.finished");
  assert.equal(finished.run.status, "cancelled");
  assert.equal(h.released.length, 1);
  assert.equal((await h.runner.send(h.store, h.conversationId, "Continue")).status, "completed");
});

it("summarizes founding history before it exceeds the recent prompt window", async () => {
  const prompts: string[] = [];
  const { runner, store, conversationId } = await setup(fakeAdapter(["not json", "not json"], { prompts }), {
    summarise: async input => {
      assert.equal(prompts.length, 0);
      assert.equal(input.messages[0]?.text, "The first founding decision.");
      return "The first founding decision must be remembered.";
    },
  });
  for (let index = 0; index < 18; index++) await store.append({ type: "founding.message", message: {
    id: newId("msg"), turnId: newId("turn"), role: index % 2 ? "studio" : "user",
    text: index ? `Later founding message ${index}` : "The first founding decision.", attachmentIds: [], createdAt: AT,
  } });
  await runner.send(store, conversationId, "What did we decide first?");
  assert.match(prompts[0]!, /The first founding decision must be remembered/);
});

it("a founding summary started at the hand-off is the one the first turn uses (issue 2801)", async () => {
  const prompts: string[] = [];
  let calls = 0, asked!: () => void;
  const asking = new Promise<void>(resolve => { asked = resolve; });
  const { runner, store, conversationId } = await setup(fakeAdapter(["not json", "not json"], { prompts }), {
    summarise: async () => { calls++; asked(); return "Started before anyone spoke."; },
  });
  for (let index = 0; index < 18; index++) await store.append({ type: "founding.message", message: {
    id: newId("msg"), turnId: newId("turn"), role: index % 2 ? "studio" : "user",
    text: `Founding message ${index}`, attachmentIds: [], createdAt: AT,
  } });
  runner.prepareSummary(store);
  await asking;
  assert.equal(prompts.length, 0, "asked at the hand-off, before any message");
  // Sent while that pass may still be writing: the turn joins it rather than asking again.
  await runner.send(store, conversationId, "What did we decide?");
  assert.equal(calls, 1);
  assert.match(prompts[0]!, /Started before anyone spoke/);
});

// The limit catches a hang, not slowness: Windows CI once took over 5 s for what Linux did in 83 ms.
it("stops founding-summary preflight without waiting for an unresponsive summariser", { timeout: 30_000 }, async () => {
  let started!: () => void;
  let release!: (value: string) => void;
  let signal: AbortSignal | undefined;
  const starting = new Promise<void>(resolve => { started = resolve; });
  const blocked = new Promise<string>(resolve => { release = resolve; });
  const createdModels: Array<string | undefined> = [];
  const h = await setup(fakeAdapter([]), {
    createdModels,
    summarise: async input => { signal = input.signal; started(); return blocked; },
  });
  for (let index = 0; index < 18; index++) await h.store.append({ type: "founding.message", message: {
    id: newId("msg"), turnId: newId("turn"), role: index % 2 ? "studio" : "user",
    text: `Founding message ${index}`, attachmentIds: [], createdAt: AT,
  } });
  const pending = h.runner.send(h.store, h.conversationId, "Continue");
  try {
    await starting;
    assert.equal(h.runner.cancel(h.conversationId), true);
    assert.equal((await pending).status, "cancelled");
    assert.equal(signal?.aborted, true);
    assert.equal(createdModels.length, 0);
  } finally { release("A late summary."); }
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await h.store.read()).events.some(event => event.event.type === "summary.updated"), false);
});

const QUEUE_ROUTING = { adapter: "fake", modelId: null, fingerprint: `sha256:${"a".repeat(64)}` };
async function queueInput(journal: WorldChatInputJournal, text: string, replyOnly = false) {
  const receipt = await journal.record({ submissionId: newId("msg"), text, attachmentIds: [],
    delivery: "next", expectedRunId: null, replyOnly }, { routing: QUEUE_ROUTING, constraints: { replyOnly } });
  assert.equal(receipt.event.type, "input.recorded");
  if (receipt.event.type !== "input.recorded") throw new Error("Expected recorded input");
  return { id: receipt.event.input.messageId, revision: receipt.queue.revision };
}

describe("running a durable queued input (SPEC-045 R-16)", () => {
  it("keeps the first reply preparing when another message joins the FIFO tail", async () => {
    const state = await setup(fakeAdapter([JSON.stringify({ reply: "Done.", candidateOperations: [], groupOperations: [] })]), {
      resolveLanguageModel: async () => { await queueInput(state.journal, "Later input"); return {}; },
    });
    const first = await queueInput(state.journal, "First input");
    assert.equal((await state.runner.sendQueued(state.journal, first.id, first.revision, QUEUE_ROUTING)).status, "completed");
    assert.deepEqual((await state.journal.read()).inputs.map(row => row.status), ["promoted", "queued"]);
  });

  it("still refuses promotion when a queue control changes during preparation", async () => {
    const state = await setup(fakeAdapter([]), {
      resolveLanguageModel: async () => { await state.journal.pause("stopped", "stop-during-preparation"); return {}; },
    });
    const first = await queueInput(state.journal, "Retained input");
    assert.equal((await state.runner.sendQueued(state.journal, first.id, first.revision, QUEUE_ROUTING)).status, "unavailable");
    assert.equal((await state.journal.read()).inputs[0]!.status, "queued");
  });

  it("shutdown cancels a queued native reply and waits for interruption to settle", async () => {
    let dispatched!: () => void, interrupted!: () => void, settle!: () => void;
    const sending = new Promise<void>(resolve => { dispatched = resolve; });
    const stopping = new Promise<void>(resolve => { interrupted = resolve; });
    const stopped = new Promise<void>(resolve => { settle = resolve; });
    const shutdown = new AbortController(), adapter = fakeAdapter([], { hang: true });
    adapter.dispatchAsync = async () => { dispatched(); return { ok: true } as never; };
    adapter.interrupt = async () => { interrupted(); await stopped; };
    const state = await setup(adapter, { closingSignal: shutdown.signal });
    const first = await queueInput(state.journal, "Draft");
    let finished = false;
    const turn = state.runner.sendQueued(state.journal, first.id, first.revision, QUEUE_ROUTING).then(outcome => { finished = true; return outcome; });
    await sending; shutdown.abort(); await stopping;
    await new Promise(resolve => setTimeout(resolve, 10)); assert.equal(finished, false);
    settle(); assert.equal((await turn).status, "cancelled");
    assert.equal((await state.runner.sendQueued(state.journal, first.id, first.revision, QUEUE_ROUTING)).status, "unavailable");
  });

  it("carries the submitted effort into queued model selection", async () => {
    let effort: string | undefined;
    const state = await setup(fakeAdapter([JSON.stringify({ reply: "Done.", candidateOperations: [], groupOperations: [] })]), {
      resolveLanguageModel: async ({ variant }) => { effort = variant; return {}; },
    });
    const receipt = await state.journal.record({ submissionId: newId("msg"), text: "Keep it quiet", attachmentIds: [],
      delivery: "next", expectedRunId: null, variant: "high" }, { routing: QUEUE_ROUTING, constraints: { replyOnly: false } });
    const row = receipt.queue.inputs[0]!;
    await state.runner.sendQueued(state.journal, row.input.messageId, receipt.queue.revision, QUEUE_ROUTING);
    assert.equal(effort, "high");
  });

  it("keeps the run slot until requested native interruption settles", async () => {
    let dispatched!: () => void, interrupted!: () => void, settle!: () => void;
    const sending = new Promise<void>(resolve => { dispatched = resolve; });
    const stopping = new Promise<void>(resolve => { interrupted = resolve; });
    const stopped = new Promise<void>(resolve => { settle = resolve; });
    const adapter = fakeAdapter([], { hang: true });
    adapter.dispatchAsync = async () => { dispatched(); return { ok: true } as never; };
    adapter.interrupt = async () => { interrupted(); await stopped; };
    const state = await setup(adapter);
    const turn = state.runner.send(state.store, state.conversationId, "Draft");
    await sending; state.runner.cancel(state.conversationId); await stopping;
    assert.equal(state.runner.isRunning(state.conversationId), true);
    settle(); assert.equal((await turn).status, "cancelled");
    assert.equal(state.runner.isRunning(state.conversationId), false);
  });

  it("retains the manuscript requirement through queued promotion and explicit retry", async () => {
    const prompts: string[] = [];
    const subject = { kind: "chapter" as const, chapterId: "neap", intent: "draft" as const };
    const state = await setup(fakeAdapter([JSON.stringify({ reply: "Consider a stronger opening.", candidateOperations: [], groupOperations: [] })], { prompts }), {
      entryContext: { kind: "production", productionId: "the-ledger-of-nights" }, describeEntry: true,
      chapterBrief: async input => { assert.equal(input.draft, true); return "The complete current manuscript."; },
    });
    const receipt = await state.journal.record({ submissionId: newId("msg"), text: "Draft the rest", attachmentIds: [],
      delivery: "next", expectedRunId: null, replyOnly: false, subject }, { routing: QUEUE_ROUTING, constraints: { replyOnly: false, subject } });
    assert.equal(receipt.event.type, "input.recorded");
    if (receipt.event.type !== "input.recorded") throw Error("Expected recorded input");
    assert.equal((await state.runner.sendQueued(state.journal, receipt.event.input.messageId, receipt.queue.revision, QUEUE_ROUTING)).status, "failed");
    const row = (await state.journal.read()).inputs[0]!;
    assert.equal(row.status, "promoted");
    assert.ok(row.turnId);
    assert.equal((await state.runner.retry(state.store, state.conversationId, row.turnId)).status, "failed", "Retry must not relax the manuscript contract");
    assert.equal(prompts.length, 4, "one corrective attempt per explicit run");
    assert.match(prompts[0]!, /explicit manuscript-writing operation/);
    assert.match(prompts[2]!, /explicit manuscript-writing operation/);
    const view = await state.view();
    assert.equal(view.messages.filter(message => message.role === "user").length, 1);
    assert.equal(view.messages.some(message => message.role === "studio"), false);
    const promotion = (await state.store.read()).events.find(one => one.event.type === "input.promoted")!.event;
    assert.ok(promotion.type === "input.promoted");
    assert.deepEqual(promotion.constraints.subject, subject);
  });

  it("promotes before dispatch, preserving the message identity used by evidence", async () => {
    const text = "The bells pass sideways.";
    const prompts: string[] = [];
    const state = await setup(fakeAdapter([async () => {
      const events = (await state.store.read()).events;
      const promotion = events.find(one => one.event.type === "input.promoted")?.event;
      assert.equal(promotion?.type, "input.promoted", "the start must be durable before model work");
      return goodAnswer(text, "bells pass sideways", queued.id);
    }], { prompts }));
    const queued = await queueInput(state.journal, text);
    assert.equal((await state.runner.sendQueued(state.journal, queued.id, queued.revision, QUEUE_ROUTING)).status, "completed");
    const view = await state.view();
    assert.deepEqual(view.messages.filter(one => one.role === "user").map(one => one.id), [queued.id]);
    assert.equal(view.candidates.length, 1, "candidate evidence resolves the admitted id");
    assert.equal(prompts.length, 1);
    assert.ok(prompts[0]!.includes(queued.id));
    const events = (await state.store.read()).events;
    assert.equal(events.filter(one => one.event.type === "turn.started").length, 0);
    assert.equal((await state.journal.read()).inputs[0]!.status, "promoted");
    assert.equal((await state.runner.sendQueued(state.journal, queued.id, queued.revision, QUEUE_ROUTING)).status, "unavailable");
    assert.equal(prompts.length, 1, "duplicate promotion never dispatches twice");
  });

  it("keeps reply-only constraints on promotion and explicit retry", async () => {
    const prompts: string[] = [];
    const state = await setup(fakeAdapter(["invalid", "invalid", JSON.stringify({ reply: "A reply.", candidateOperations: [], groupOperations: [] })], { prompts }), { describeEntry: true });
    const queued = await queueInput(state.journal, "Just answer, don't change anything.", true);
    assert.equal((await state.runner.sendQueued(state.journal, queued.id, queued.revision, QUEUE_ROUTING)).status, "failed");
    const row = (await state.journal.read()).inputs[0]!;
    assert.equal(row.status, "promoted", "failure does not put a spent primary turn back in the queue");
    assert.ok(row.turnId);
    assert.equal((await state.runner.retry(state.store, state.conversationId, row.turnId)).status, "completed");
    assert.ok(prompts[0]!.includes("Propose no action this turn") && prompts[2]!.includes("Propose no action this turn"));
    assert.ok(prompts[2]!.includes(queued.id));
    assert.equal((await state.view()).messages.filter(one => one.role === "user").length, 1);
    const events = (await state.store.read()).events;
    const promotion = events.find(one => one.event.type === "input.promoted")!.event;
    assert.ok(promotion.type === "input.promoted" && promotion.constraints.replyOnly);
    assert.equal(events.some(one => one.event.type === "turn.constraints"), false, "constraints and primary start are atomic");
  });

  it("refuses a stale context, releases the slot, and leaves the input waiting", async () => {
    const prompts: string[] = [];
    let changeContext = true;
    const state = await setup(fakeAdapter([JSON.stringify({ reply: "Noted.", candidateOperations: [], groupOperations: [] })], { prompts }), {
      resolveLanguageModel: async () => {
        if (changeContext) { changeContext = false; await state.store.append({ type: "conversation.metadata-updated", title: "Changed" }, { at: AT }); }
        return {};
      },
    });
    const queued = await queueInput(state.journal, "Wait for my context.");
    assert.equal((await state.runner.sendQueued(state.journal, queued.id, queued.revision, QUEUE_ROUTING)).status, "unavailable");
    assert.equal(prompts.length, 0);
    assert.equal(state.runner.isRunning(state.conversationId), false);
    assert.equal((await state.journal.read()).inputs[0]!.status, "queued");
    assert.equal((await state.runner.sendQueued(state.journal, queued.id, queued.revision, QUEUE_ROUTING)).status, "completed");
  });

  it("Stop during context preparation prevents promotion and native work", async () => {
    const prompts: string[] = [];
    const state = await setup(fakeAdapter([], { prompts }), {
      resolveLanguageModel: async () => { state.runner.cancel(state.conversationId); return {}; },
    });
    const queued = await queueInput(state.journal, "Stop before it starts.");
    assert.equal((await state.runner.sendQueued(state.journal, queued.id, queued.revision, QUEUE_ROUTING)).status, "cancelled");
    assert.equal(prompts.length, 0);
    const queue = await state.journal.read();
    assert.equal(queue.inputs[0]!.status, "queued");
    assert.equal(queue.pauseReason, "stopped", "Stop pauses the queue durably, so the next advance cannot restart it (R-17)");
    assert.equal(state.runner.isRunning(state.conversationId), false);
    assert.equal((await state.runner.sendQueued(state.journal, queued.id, queue.revision, QUEUE_ROUTING)).status, "unavailable");
  });

  it("starts a world conversation's queued input on the default model the resolver supplies", async () => {
    const createdModels: Array<string | undefined> = [];
    const requested: Array<string | undefined> = [];
    const state = await setup(fakeAdapter([JSON.stringify({ reply: "Noted.", candidateOperations: [], groupOperations: [] })]), {
      createdModels,
      resolveLanguageModel: async ({ modelId }) => {
        requested.push(modelId);
        return modelId === undefined ? { modelId: "local-default", sessionModel: "local-default" }
          : { modelId, reason: "A language model can only be chosen inside a production." };
      },
    });
    const queued = await queueInput(state.journal, "Use whatever is set.");
    assert.equal((await state.runner.sendQueued(state.journal, queued.id, queued.revision, QUEUE_ROUTING)).status, "completed");
    assert.deepEqual(requested, [undefined], "no model is asked for where none can be chosen");
    assert.deepEqual(createdModels, ["local-default"]);
    const promotion = (await state.store.read()).events.find(one => one.event.type === "input.promoted")!.event;
    assert.ok(promotion.type === "input.promoted" && promotion.run.model === "local-default");
  });

  it("refuses a paused or overtaking input before any model work", async () => {
    let resolved = 0;
    const state = await setup(fakeAdapter([]), { resolveLanguageModel: async () => { resolved++; return {}; } });
    const first = await queueInput(state.journal, "First");
    const second = await queueInput(state.journal, "Second");
    assert.equal((await state.runner.sendQueued(state.journal, second.id, second.revision, QUEUE_ROUTING)).status, "unavailable");
    const paused = await state.journal.pause("stopped", "stop");
    assert.equal((await state.runner.sendQueued(state.journal, first.id, paused.queue.revision, QUEUE_ROUTING)).status, "unavailable");
    assert.equal(resolved, 0);
  });

  it("registers before reading the journal so an immediate Stop and ordinary Send cannot miss it", async () => {
    const prompts: string[] = [];
    const state = await setup(fakeAdapter([], { prompts }));
    const queued = await queueInput(state.journal, "Registered before the first await");
    const completion = state.runner.sendQueued(state.journal, queued.id, queued.revision, QUEUE_ROUTING);
    assert.equal(state.runner.isRunning(state.conversationId), true);
    assert.equal(state.runner.cancel(state.conversationId), true);
    assert.equal((await state.runner.send(state.store, state.conversationId, "An overlapping message")).status, "unavailable");
    assert.equal((await completion).status, "cancelled");
    assert.equal(prompts.length, 0);
    assert.equal((await state.journal.read()).inputs[0]!.status, "queued");
    assert.equal((await state.journal.read()).pauseReason, "stopped");
  });

  it("a failed promotion write never creates a native session or loses the waiting input", async t => {
    const prompts: string[] = [];
    const sessions: Array<string | undefined> = [];
    const state = await setup(fakeAdapter([], { prompts }), { createdModels: sessions });
    const queued = await queueInput(state.journal, "Retain me on disk failure");
    t.mock.method(state.journal, "promote", async () => { throw new Error("simulated sync failure"); });
    await assert.rejects(state.runner.sendQueued(state.journal, queued.id, queued.revision, QUEUE_ROUTING), /simulated sync failure/);
    assert.equal(sessions.length, 0);
    assert.equal(prompts.length, 0);
    assert.equal(state.runner.isRunning(state.conversationId), false);
    assert.equal((await state.journal.read()).inputs[0]!.status, "queued");
  });

  it("refuses FIFO overtaking, paused queues and model substitution before dispatch", async () => {
    const prompts: string[] = [];
    const state = await setup(fakeAdapter([], { prompts }));
    const first = await queueInput(state.journal, "First");
    const second = await queueInput(state.journal, "Second");
    assert.equal((await state.runner.sendQueued(state.journal, second.id, second.revision, QUEUE_ROUTING)).status, "unavailable");
    assert.equal((await state.runner.sendQueued(state.journal, first.id, second.revision, { ...QUEUE_ROUTING, modelId: "another" })).status, "unavailable");
    const paused = await state.journal.pause("stopped", "stop");
    assert.equal((await state.runner.sendQueued(state.journal, first.id, paused.queue.revision, QUEUE_ROUTING)).status, "unavailable");
    assert.equal(prompts.length, 0);
    assert.ok((await state.journal.read()).inputs.every(row => row.status === "queued"));
  });

  it("refuses Retry when an invalid promotion could replace the original constraints or model", async () => {
    const prompts: string[] = [];
    const createdModels: Array<string | undefined> = [];
    const h = await setup(fakeAdapter(["bad", "bad"], { prompts }), { createdModels });
    const outcome = await h.runner.send(h.store, h.conversationId, "Only discuss this passage", [],
      { kind: "passage", chapterId: "neap", paragraph: 2, text: "Six, and the tide" }, "original-model", true);
    assert.equal(outcome.status, "failed");
    const started = (await h.store.read()).events.find(one => one.event.type === "turn.started");
    assert.ok(started?.event.type === "turn.started");
    const invalidRun = { ...started.event.run, id: newId("run"), model: "different-model" };
    await h.store.append({ type: "input.promoted", messageId: started.event.message.id, turnId: invalidRun.turnId,
      runId: invalidRun.id, run: invalidRun, message: started.event.message, constraints: { replyOnly: false },
      queueRevision: 1, commandDigest: `sha256:${"a".repeat(64)}` }, { at: AT });
    const before = (await h.store.read()).events;
    const sent = [...prompts], models = [...createdModels];
    const retried = await h.runner.retry(h.store, h.conversationId, invalidRun.turnId);
    assert.equal(retried.status, "failed");
    assert.match(retried.status === "failed" ? retried.reason : "", /history needs repair/);
    assert.deepEqual(prompts, sent, "damaged history cannot start another model call");
    assert.deepEqual(createdModels, models, "the invalid model never creates a session");
    assert.deepEqual((await h.store.read()).events, before, "no retry or replacement constraints are recorded");
  });
});


it("renders a recovered earlier action's completed receipt in the next model prompt (SPEC-051 R-41)", async () => {
  const prompts: string[] = [];
  const { runner, store, conversationId } = await setup(fakeAdapter([JSON.stringify({ reply: "Noted.", candidateOperations: [], groupOperations: [] })], { prompts }));
  const world = (await scanWorld(FIXTURE_WORLD)).bundle;
  const binding = receiptBinding(conversationId, world.meta.worldId);
  const { authority: _authority, authorityRevision: _authorityRevision, previewDigest: _previewDigest, shown: _shown, status: _status, preparedAt: _preparedAt, ...intent } = binding;
  await store.append({ type: "action.prepare-intent", intent }, { at: AT });
  await store.append({ type: "action.prepared", binding }, { at: AT });
  const takeId = newId("tk");
  await store.append({ type: "action.status-changed", actionId: binding.actionId, expectedStatus: "pending", status: "completed",
    receipt: { kind: "take", id: takeId, summary: "C:/private/result" } }, { at: AT });
  await runner.send(store, conversationId, "What did we make?");
  assert.match(prompts[0]!, /Recorded action outcomes/);
  assert.match(prompts[0]!, new RegExp(takeId));
  assert.match(prompts[0]!, /"status":"completed"/);
  assert.doesNotMatch(prompts[0]!, /C:\/private/);
  // What a reply may say was done (issue 3137) points at this section and this status by name.
  assert.match(prompts[0]!, /^## Recorded action outcomes$/m);
  assert.match(prompts[0]!, /has been made only when its card is recorded as completed under Recorded action outcomes/);
});

describe("an audio drama's create card is fenced before it is durable (SPEC-057 R-82, codex on PR 1866)", () => {
  it("raises the world to schema 90 before the turn that prepares it is written", async () => {
    const worldPath = await tempDir("arke-run-drama-");
    const conversationId = newId("cv") as ConversationId;
    const store = new WorldChatStore(conversationDir(worldPath, conversationId));
    await store.create(conversationId, AT);
    await store.append({ type: "conversation.created", title: "make one", entryContext: { kind: "world" } }, { at: AT });
    const bundle: WorldBundle = (await scanWorld(FIXTURE_WORLD)).bundle;
    const raised: Array<{ version: number; turnWritten: boolean }> = [];
    const checkId = newId("check");
    const answer = JSON.stringify({ reply: "Here is the card.", candidateOperations: [], groupOperations: [],
      actions: [{ kind: "production-create", production: { title: "Low Water", medium: "story", productionKind: "audio-drama" }, checkReceiptIds: [checkId] }] });
    const runner = new WorldChatRunner({
      adapter: fakeAdapter([answer]),
      prepare: async () => ({ cwd: worldPath, leaseToken: "t".repeat(64) }),
      release: async () => {},
      receiptsFor: (runId) => [{ id: checkId, runId, tool: "target-read", status: "complete", consulted: [], at: AT,
        target: { requirement: "production-metadata", id: bundle.meta.worldId }, observedRevisionOrDigest: "fence", complete: true }] as never,
      runCheckPlan: async () => ({ receipts: [], canonRevision: bundle.meta.canonRevision }),
      evidenceSources: (messages: readonly WorldChatMessage[]) => ({ messages, bundle, attachments: [], attachmentText: new Map() }),
      prepareActions: () => [{ payload: { kind: "world-chat-production-create",
        plan: { production: { id: "low-water", title: "Low Water", format: "story", medium: "story", kind: "audio-drama" } } }, intent: {} }] as never,
      bindActions: async () => {},
      raiseSchemaBoundary: async (version) => {
        raised.push({ version, turnWritten: (await store.read()).events.some(({ event }) => event.type === "turn.completed") });
        // Stop here: what is asserted is that the fence came first, not what the stub intent writes.
        throw new Error("fenced");
      },
      now: NOW,
    });
    await runner.send(store, conversationId, "Make an audio drama of Low Water").catch(() => {});
    assert.deepEqual(raised.find(entry => entry.version === 90), { version: 90, turnWritten: false },
      JSON.stringify((await store.read()).events.map(({ event }) => event.type === "run.finished" ? event.run : event.type)));
  });
});
