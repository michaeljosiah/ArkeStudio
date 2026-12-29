import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  newId,
  migrateLegacyScene,
  type ChatAttachmentId,
  type ConversationId,
  type RunId,
  type WorldChatAttachment,
  type WorldChatCheckReceipt,
  type ProductionTimeline,
  WorldChangeCandidateSchema,
  type WorldChangeCandidate,
  type CandidateGroup,
  type WorldChatStoredEvent,
  type ArkeTargetReadPage,
  type ArtifactSidecar,
  type Sheet,
  type Take,
  type WorldBundle,
  chapterCalled,
  CRAFT_SKILLS,
  cutJoins,
  deriveProductionReadiness,
  JoinVerdictRecordSchema,
} from "@arke-studio/contracts";
import { WorldIndex } from "../../src/index-db/world-index.js";
import { WorldQueryServer } from "../../src/harness/world-query.js";
import { WorldChatAttachmentStore } from "../../src/world-chat/attachments.js";
import { LeaseDeniedError, QueryLeaseRegistry } from "../../src/world-chat/lease.js";
import { HIDDEN_RECEIPT_TOOLS } from "../../src/world-chat/project.js";
import { RetrievalError, WorldChatRetrieval, type RetrievalDeps } from "../../src/world-chat/retrieval.js";
import { WorldChatService } from "../../src/world-chat/service.js";
import { assembleContext } from "../../src/world-chat/context.js";
import { conversationDir, WorldChatStore } from "../../src/world-chat/store.js";
import { buildItemsFence, exportsFence, referenceKitFence, takesFence, takesReadFence, timelineFence, TARGET_READ_PAGE_CHARS, type ArkeBuildItemRead, type ArkeExportReadRecord } from "../../src/world-chat/target-reads.js";
import { fixtureBundle } from "../index-db/helpers.js";
import { makeTempWorld } from "../world/helpers.js";
import { tempDir } from "../tmp.js";

/**
 * The leased read surface and its receipts (#70 §9.2–§9.4).
 *
 * The receipts are the part that matters. A candidate is called new because a search happened and
 * found nothing — so a search that could not run must say so, and never look like one that ran and
 * came back empty.
 */

const NOW = () => "2026-08-06T10:00:00Z";

async function harness(options: {
  withIndex?: boolean;
  timelineReadGeneration?: () => object;
  buildItems?: () => readonly ArkeBuildItemRead[];
  exports?: (worldId: string) => readonly ArkeExportReadRecord[];
  withDrafts?: boolean;
  drafts?: RetrievalDeps["getConversationDrafts"];
  textBudget?: number;
  /** Sheets added to the fixture before it is indexed. */
  addSheets?: (bundle: WorldBundle) => Sheet[];
} = {}) {
  const worldDir = await makeTempWorld();
  const bundle = await fixtureBundle();
  if (options.addSheets) bundle.sheets = [...bundle.sheets, ...options.addSheets(bundle)];
  const index = options.withIndex === false ? null : WorldIndex.open(worldDir, bundle);

  const worldPath = await tempDir("arke-retrieval-");
  const conversationId = newId("cv") as ConversationId;
  const runId = newId("run") as RunId;
  const log = new WorldChatStore(conversationDir(worldPath, conversationId));
  await log.create(conversationId, NOW());
  await log.append(
    { type: "conversation.created", title: "retrieval", entryContext: { kind: "world" } },
    { at: NOW() },
  );

  const attachments = new WorldChatAttachmentStore(worldPath, NOW);
  const state = { world: bundle.meta.worldId as string | null };
  const leases = new QueryLeaseRegistry(() => state.world, () => 1_000);
  const known = new Map<string, WorldChatAttachment>();

  const retrieval = new WorldChatRetrieval({
    leases,
    getBundle: () => bundle,
    timelineReadGeneration: options.timelineReadGeneration,
    getIndex: () => index,
    attachments,
    findAttachment: async (_lease, id) => known.get(id) ?? null,
    ...(options.withDrafts ? { getConversationDrafts: async (lease: import("../../src/world-chat/lease.js").QueryLease) => {
      const loaded = await new WorldChatService(worldPath).load(lease.conversationId);
      if (!loaded || loaded.problems.length) throw new RetrievalError("unavailable", "The retained drafts could not be read completely.");
      return loaded;
    } } : {}),
    ...(options.drafts ? { getConversationDrafts: options.drafts } : {}),
    ...(options.textBudget !== undefined ? { textBudgetChars: () => options.textBudget! } : {}),
    ...(options.exports ? { getExports: () => options.exports!(bundle.meta.worldId) } : {}),
    ...(options.buildItems ? { getBuildItems: options.buildItems } : {}),
    now: NOW,
  });

  const mint = (allowed: ChatAttachmentId[] = []) =>
    leases.mint({ worldId: bundle.meta.worldId, conversationId, runId, allowedAttachmentIds: allowed });

  return { retrieval, leases, mint, state, attachments, conversationId, known, index, runId, bundle, log, worldPath };
}

function retainedSheet(conversationId: ConversationId, type: "character" | "location" | "faction"): WorldChangeCandidate {
  return WorldChangeCandidateSchema.parse({ id: newId("cand"), conversationId, revision: 1, status: "live", settledness: "tentative",
    subject: { kind: "new", label: type }, title: `Retained ${type}`, rationale: "Keep every authored word.", sourceMessageIds: [], evidence: [],
    checks: { state: "partial", basedOnCanonRevision: 1, required: ["sheet-search", "canon-search"], completed: [], consulted: [], likelyDuplicates: [], possibleAmendments: [], contradictionCandidates: [], explanation: "Historical checks." },
    createdAt: NOW(), updatedAt: NOW(), classification: "sheet.create", draft: { type, name: `Retained ${type}`, role: "Keeper", billing: "Supporting", region: "Harbour", canonRules: [], links: [],
      sections: [{ heading: "Look", body: "First paragraph with an exact line break.\n\n" + "Unabridged harbour prose. ".repeat(260) }, { heading: "Sound", body: "A low bell.\n\nThen silence." }] } });
}

function retainedTurn(candidates: WorldChangeCandidate[] = [], groups: CandidateGroup[] = []): WorldChatStoredEvent {
  const turnId = newId("turn");
  return { type: "turn.completed", message: { id: newId("msg"), turnId, role: "studio", text: "A later reply.", attachmentIds: [], createdAt: NOW() },
    run: { id: newId("run"), turnId, basedOnConversationSeq: 0, status: "completed", adapter: "fake", harnessCleanup: "not-required", contextDigest: `sha256:${"a".repeat(64)}`, startedAt: NOW(), endedAt: NOW() }, receipts: [], candidates, groups, tombstones: [] };
}

it("pages authored chapter plans through media progress while full reads and prose changes remain fenced (#2065)", async () => {
  const h = await harness({ withIndex: false }), token = h.mint().token;
  const production = h.bundle.productions.find(p => p.meta.id === "the-ledger-of-nights")!;
  const chapter = production.chapters[0]!;
  const args = { productionId: production.meta.id, limit: 1 };
  const read = async (extra: Record<string, unknown> = {}) => {
    const outcome = await h.retrieval.call(token, "list_chapters", { ...args, ...extra });
    return { page: outcome.result as ArkeTargetReadPage, receipt: outcome.receipt };
  };
  const full = await read(), plan = await read({ section: "plan" });
  assert.equal(plan.receipt.target?.id, `${production.meta.id}::plan`);
  assert.equal(plan.receipt.complete, false);
  assert.equal(plan.page.total, production.chapters.length);
  chapter.audiobook = { chapterVersion: chapter.version, hash: chapter.bodyHash!, takes: 1, flagged: 0, updatedAt: NOW() };
  chapter.voices = { unreadable: true };
  chapter.continuity = { unreadable: true };
  const reread = await read({ section: "plan" });
  assert.deepEqual(reread.page.items, plan.page.items, "derived records are never supplied by an authored-only read");
  assert.equal(reread.receipt.observedRevisionOrDigest, plan.receipt.observedRevisionOrDigest);
  assert.notEqual((await read()).receipt.observedRevisionOrDigest, full.receipt.observedRevisionOrDigest);
  assert.deepEqual((await read()).page.items[0], { ...chapter, called: chapterCalled(production.chapters, chapter) }, "the default still serves the complete summary");
  let page = plan.page;
  const items = [...page.items];
  while (page.nextCursor) { page = (await read({ section: "plan", cursor: page.nextCursor })).page; items.push(...page.items); }
  assert.equal(page.complete, true);
  assert.deepEqual(items, [...production.chapters].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
    .map(({ audiobook: _a, voices: _v, continuity: _c, ...authored }) => ({ ...authored, called: chapterCalled(production.chapters, authored) })));
  await assert.rejects(read({ cursor: full.page.nextCursor }), /changed while it was being read/);
  await assert.rejects(read({ cursor: plan.page.nextCursor }), /different target/);
  await assert.rejects(read({ section: "audio" }), /section must be plan/);
  chapter.hash = "changed-prose";
  await assert.rejects(read({ section: "plan", cursor: plan.page.nextCursor }), /changed while it was being read/);
});

// Na Love or Juju (issue 3215): its prologue is unnumbered, so Gold on Gold is the book's Chapter 1
// at place 2. Arke named it by place ("ch. 2"); every chapter summary now says what the book calls it.
it("says what the book calls each chapter, a prologue by its own title", async () => {
  const h = await harness({ withIndex: false }), token = h.mint().token;
  const production = h.bundle.productions.find(p => p.meta.id === "the-ledger-of-nights")!;
  const ordered = [...production.chapters].sort((a, b) => a.order - b.order);
  ordered[0]!.title = "Prologue";
  ordered[1]!.title = "Gold on Gold";
  for (const section of [undefined, "plan"]) {
    const read = await h.retrieval.call(token, "list_chapters", { productionId: production.meta.id, limit: 20, ...(section ? { section } : {}) });
    const items = (read.result as ArkeTargetReadPage).items as Array<{ title: string; called: string }>;
    assert.deepEqual(items.map(item => [item.title, item.called]), [["Prologue", "Prologue"], ["Gold on Gold", "Chapter 1"],
      ...ordered.slice(2).map((chapter, n) => [chapter.title, `Chapter ${n + 2}`])]);
  }
});

describe("retained proposition reads", () => {
  it("reopens exact location, character and faction drafts outside the message window without bloating the prompt", async () => {
    const h = await harness({ withIndex: false, withDrafts: true }), token = h.mint().token;
    const candidates = (["location", "character", "faction"] as const).map(type => retainedSheet(h.conversationId, type));
    const messageId = newId("msg"), text = "Keep these three as tentative drafts.";
    const original = retainedTurn(); if (original.type !== "turn.completed") throw new Error("Expected a completed turn");
    await h.log.append({ type: "turn.started", message: { ...original.message, id: messageId, role: "user", text }, run: { ...original.run, status: "running" } }, { at: NOW() });
    candidates.forEach(c => { c.sourceMessageIds = [messageId]; c.evidence = [{ kind: "message", messageId, quote: text, start: 0, end: text.length, purpose: "intent" }]; });
    const group: CandidateGroup = { id: newId("grp"), conversationId: h.conversationId, revision: 1, title: "Harbour inhabitants", rationale: "Their links land together.", members: candidates.map(c => ({ candidateId: c.id, revision: c.revision })), atomic: true, status: "live" };
    candidates.forEach(c => { c.groupId = group.id; });
    await h.log.append({ ...original, candidates, groups: [group] }, { at: NOW() });
    for (let n = 0; n < 28; n++) await h.log.append(retainedTurn(), { at: NOW() });
    const reopened = await new WorldChatService(h.worldPath).load(h.conversationId, { messageLimit: 1 });
    assert.equal(reopened!.messages.length, 1); assert.deepEqual(reopened!.candidates, candidates);
    const prompt = assembleContext({ candidates: reopened!.candidates, groups: reopened!.groups, messages: reopened!.messages, tombstones: [], currentUserMessage: "Settle the retained drafts.", currentUserMessageId: newId("msg") });
    assert.match(prompt.registry, /get_candidate/); assert.ok(!prompt.registry.includes("Unabridged harbour prose"));
    for (const candidate of candidates) {
      let cursor: string | null = null, text = "", pages = 0;
      do {
        const read = await h.retrieval.call(token, "get_candidate", { candidateId: candidate.id, expectedRevision: 1, limit: 1, ...(cursor ? { cursor } : {}) });
        const page = read.result as import("@arke-studio/contracts").ArkeTargetReadPage;
        assert.deepEqual(read.receipt.target, { requirement: "conversation-candidate", id: `${h.conversationId}:${candidate.id}` });
        assert.deepEqual(read.receipt.consulted, []); assert.equal(read.receipt.complete, page.complete);
        for (const chunk of page.items as { offset: number; text: string }[]) { assert.equal(chunk.offset, text.length); assert.ok(chunk.text.length <= 4000); text += chunk.text; }
        cursor = page.nextCursor; pages++;
      } while (cursor);
      assert.ok(pages > 1); assert.deepEqual(JSON.parse(text), { candidate, groups: [group] });
    }
    assert.deepEqual((await new WorldChatService(h.worldPath).load(h.conversationId))!.candidates, candidates, "reads never revise the journal");
  });

  it("fences changed drafts, groups, foreign cursors and missing identities", async () => {
    const h = await harness({ withIndex: false, withDrafts: true }), token = h.mint().token;
    const candidate = retainedSheet(h.conversationId, "location");
    const group: CandidateGroup = { id: newId("grp"), conversationId: h.conversationId, revision: 1, title: "Pair", rationale: "Original", members: [{ candidateId: candidate.id, revision: 1 }], atomic: true, status: "live" };
    await h.log.append(retainedTurn([candidate], [group]), { at: NOW() });
    const args = { candidateId: candidate.id, expectedRevision: 1, limit: 1 };
    const first = await h.retrieval.call(token, "get_candidate", args), cursor = (first.result as { nextCursor: string }).nextCursor;
    await assert.rejects(h.retrieval.call(h.mint().token, "get_candidate", { ...args, cursor }), /cursor is not valid/);
    await h.log.append(retainedTurn([], [{ ...group, revision: 2, rationale: "Changed" }]), { at: NOW() });
    await assert.rejects(h.retrieval.call(token, "get_candidate", { ...args, cursor }), /changed while it was being read/);
    await h.log.append(retainedTurn([{ ...candidate, revision: 2, settledness: "settled" }]), { at: NOW() });
    await assert.rejects(h.retrieval.call(token, "get_candidate", args), /proposition changed/);
    const missing = await h.retrieval.call(token, "get_candidate", { ...args, candidateId: newId("cand") });
    assert.equal(missing.receipt.status, "empty"); assert.equal(missing.receipt.complete, true);
    const foreign = h.leases.mint({ worldId: h.bundle.meta.worldId, conversationId: newId("cv"), runId: newId("run") });
    assert.equal((await h.retrieval.call(foreign.token, "get_candidate", args)).receipt.status, "unavailable");
  });

  it("bounds reads and distinguishes unavailable journals from absence", async () => {
    const h = await harness({ withIndex: false, withDrafts: true, textBudget: 5000 }), token = h.mint().token;
    const candidate = retainedSheet(h.conversationId, "character"); await h.log.append(retainedTurn([candidate]), { at: NOW() });
    const args = { candidateId: candidate.id, expectedRevision: 1, limit: 1 };
    const first = await h.retrieval.call(token, "get_candidate", args);
    await assert.rejects(h.retrieval.call(token, "get_candidate", { ...args, cursor: (first.result as { nextCursor: string }).nextCursor }), /as much retained draft/);
    const absent = await harness({ withIndex: false });
    assert.equal((await absent.retrieval.call(absent.mint().token, "get_candidate", args)).receipt.status, "unavailable");
    const switching = await harness({ withIndex: false, drafts: async () => { switching.state.world = "another-world"; return { candidates: [], groups: [] }; } });
    await assert.rejects(switching.retrieval.call(switching.mint().token, "get_candidate", args), LeaseDeniedError);
  });
});

describe("bounded inventory reads", () => {
  it("transfers every large sidecar exactly while keeping cursors and receipts inside bounded replies", async () => {
    const h = await harness({ withIndex: false }), token = h.mint().token;
    const artifacts: ArtifactSidecar[] = Array.from({ length: 23 }, (_, n) => ({ id: newId("ar"), kind: "image", file: `ledger-${n}.png`,
      hash: "sha256:0123456789abcdef", origin: { by: "user", importedFrom: ('Harbour\\\"\n\t\u0000 🌊 ' + n).repeat(1100) }, links: [], created: NOW() }));
    h.bundle.artifacts = artifacts;
    const chunks = new Map<string, { text: string; next: number }>();
    let cursor: string | null = null, pages = 0;
    do {
      const read = await h.retrieval.call(token, "list_artifacts", { limit: 20, ...(cursor ? { cursor } : {}) });
      const page = read.result as ArkeTargetReadPage, serialized = JSON.stringify(read, null, 2);
      assert.ok(serialized.length < 16_000, `Reply was ${serialized.length} characters`);
      assert.ok(serialized.indexOf('"nextCursor"') < serialized.indexOf('"items"'));
      assert.equal(read.receipt.complete, page.nextCursor === null);
      for (const row of page.items as { kind: string; recordKey: string; part: number; parts: number; text: string }[]) {
        assert.equal(row.kind, "record-chunk");
        const previous = chunks.get(row.recordKey) ?? { text: "", next: 1 };
        assert.equal(row.part, previous.next); assert.ok(row.part <= row.parts);
        chunks.set(row.recordKey, { text: previous.text + row.text, next: row.part + 1 });
      }
      cursor = page.nextCursor; pages++;
    } while (cursor);
    assert.ok(pages > artifacts.length);
    assert.deepEqual([...chunks.values()].map(chunk => JSON.parse(chunk.text)), [...artifacts].sort((a, b) => a.id.localeCompare(b.id)));
  });

  // Na Love or Juju's sheets (issue 3214): list_sheets paged by rows alone sent 82 KB in one page,
  // and the harness saved it to a file and showed the model a preview. Every page stays inside the
  // budget; sheets come whole, and only one too large for a page of its own is split.
  it("pages many large sheets inside the size budget, splitting only a sheet no page could hold", async () => {
    const h = await harness({ withIndex: false }), token = h.mint().token;
    const base = h.bundle.sheets.find(sheet => sheet.type === "character")!;
    const sheet = (n: number, words: number) => ({ ...structuredClone(base), id: `trader-${String(n).padStart(2, "0")}`, name: `Trader ${n}`,
      sections: [{ heading: "Essence", body: `Trader ${n} has sold along Iwo Road since the flyover went up. `.repeat(words) }] });
    const sheets = [...Array.from({ length: 33 }, (_, n) => sheet(n, 80)), sheet(33, 1_200)];
    h.bundle.sheets = sheets;
    const whole: unknown[] = [], chunks = new Map<string, string>();
    let cursor: string | null = null, pages = 0;
    do {
      const read = await h.retrieval.call(token, "list_sheets", { limit: 20, ...(cursor ? { cursor } : {}) });
      const page = read.result as ArkeTargetReadPage;
      const size = JSON.stringify({ items: page.items }, null, 2).length;
      assert.ok(size <= TARGET_READ_PAGE_CHARS, `page ${pages + 1} was ${size} characters`);
      assert.equal(read.receipt.complete, page.nextCursor === null);
      for (const row of page.items as Array<{ kind?: string; recordKey?: string; text?: string }>) {
        if (row.kind === "record-chunk") chunks.set(row.recordKey!, (chunks.get(row.recordKey!) ?? "") + row.text);
        else whole.push(row);
      }
      cursor = page.nextCursor; pages++;
    } while (cursor);
    assert.ok(pages > 3);
    assert.deepEqual([...chunks.keys()], ["trader-33"], "only the sheet too large for a page is split");
    assert.deepEqual([...whole, ...[...chunks.values()].map(text => JSON.parse(text))], sheets, "every sheet once, in order");
  });

  it("reads just the named prop or artifact, rejects foreign cursors and fences changes to that record", async () => {
    const h = await harness({ withIndex: false }), token = h.mint().token;
    const prop = { id: newId("prop"), name: "Ledger", states: Array.from({ length: 90 }, (_, n) => ({ id: newId("pst"), name: `State ${n}` })) };
    h.bundle.props = [prop, { id: newId("prop"), name: "Lantern", states: [] }];
    const args = { propId: prop.id, limit: 1 };
    const first = await h.retrieval.call(token, "list_references", args), cursor = (first.result as ArkeTargetReadPage).nextCursor!;
    assert.deepEqual(first.receipt.target, { requirement: "references", id: `prop:${prop.id}` });
    assert.equal(first.receipt.complete, false);
    await assert.rejects(h.retrieval.call(token, "list_references", { ...args, propId: h.bundle.props[1]!.id, cursor }), /different target/);
    await assert.rejects(h.retrieval.call(token, "list_references", { cursor }), /different target/);
    h.bundle.props[1]!.name = "Unrelated change";
    assert.equal((await h.retrieval.call(token, "list_references", { ...args, cursor })).receipt.observedRevisionOrDigest, first.receipt.observedRevisionOrDigest);
    prop.name = "Changed ledger";
    await assert.rejects(h.retrieval.call(token, "list_references", { ...args, cursor }), /changed while it was being read/);
    const artifact: ArtifactSidecar = { id: newId("ar"), kind: "image", file: "ledger.png", hash: "sha256:0123456789abcdef", origin: { by: "user" }, links: [], created: NOW() };
    h.bundle.artifacts = [artifact, { ...artifact, id: newId("ar"), file: "other.png" }];
    const read = await h.retrieval.call(token, "list_artifacts", { artifactId: artifact.id });
    assert.deepEqual((read.result as ArkeTargetReadPage).items, [artifact]);
    assert.deepEqual(read.receipt.target, { requirement: "artifacts", id: `artifact:${artifact.id}` });
    assert.equal(read.receipt.complete, true);
    const absent = await h.retrieval.call(token, "list_artifacts", { artifactId: newId("ar") });
    assert.equal(absent.receipt.status, "empty"); assert.equal(absent.receipt.complete, true);
  });

  it("reads only sound linked to the assembled scenes and keeps the full inventory fence (#3838)", async () => {
    const h = await harness({ withIndex: false }), token = h.mint().token;
    const args = { productionId: "saltlight", sceneIds: ["sc_04"] };
    const bed: ArtifactSidecar = { id: newId("ar"), kind: "audio", file: "room.wav", hash: "sha256:0123456789abcdef",
      origin: { by: "user" }, links: ["sc_04"], created: NOW() };
    const clip: ArtifactSidecar = { ...bed, id: newId("ar"), kind: "video", file: "room.mp4", production: "saltlight", mediaInfo: { hasAudio: true, durationSec: 2 } };
    h.bundle.artifacts = [bed, clip, { ...bed, id: newId("ar"), production: "another-film" },
      { ...clip, id: newId("ar"), mediaInfo: { hasAudio: false, durationSec: 2 } },
      ...Array.from({ length: 7516 }, () => ({ ...bed, id: newId("ar"), links: ["sc_02"] }))];
    const read = await h.retrieval.call(token, "list_artifacts", args);
    assert.deepEqual((read.result as ArkeTargetReadPage).items, [bed, clip].sort((a, b) => a.id.localeCompare(b.id)));
    assert.equal(read.receipt.complete, true);
    const first = await h.retrieval.call(token, "list_artifacts", { ...args, limit: 1 });
    const cursor = first.receipt.nextCursor!;
    assert.ok(cursor);
    await assert.rejects(h.retrieval.call(token, "list_artifacts", { cursor }), /different target/);
    await assert.rejects(h.retrieval.call(token, "list_artifacts", { ...args, artifactId: bed.id }));
    await assert.rejects(h.retrieval.call(token, "list_artifacts", { ...args, sceneIds: ["sc_04", "sc_04"] }));
    await assert.rejects(h.retrieval.call(token, "list_artifacts", { ...args, sceneIds: ["sc_unknown"] }));
    h.bundle.artifacts.push({ ...bed, id: newId("ar"), links: [] });
    await assert.rejects(h.retrieval.call(token, "list_artifacts", { ...args, cursor }), /changed while it was being read/);
  });

  // The owner's library had passed 1,300 rows twenty at a time, and a look or a place picture needs
  // one kit (issue 3295, SPEC-041 R-117, R-119, R-120). The read is that kit's every record, its
  // pictures ready for view_image.
  it("reads one sheet's kit alone, its pictures ready for view_image, and fences that kit alone", async () => {
    const h = await harness({ withIndex: false }), token = h.mint().token;
    const take = (sheetId: string, n: number): Take => ({ id: newId("tk") as Take["id"], coversShots: [], kind: "look", reference: { sheetId },
      provider: "fal", model: "test-image", provenance: { canonRevision: 1, sheets: { [sheetId]: 1 } }, references: [], params: {},
      cost: { estimatedMicroUsd: 0, actualMicroUsd: 0 }, dispatchedAt: NOW(), media: `look-${n}.png` });
    const mine = [take("maren-kest", 1), take("maren-kest", 2)], theirs = Array.from({ length: 1_100 }, (_, n) => take("the-chorister", n));
    h.bundle.referenceTakes = [...theirs, ...mine];
    h.bundle.referenceReviews = [{ ts: NOW(), takeId: theirs[0]!.id, decision: "reject", by: "author" }, { ts: NOW(), takeId: mine[1]!.id, decision: "reject", by: "author" }];
    h.bundle.referenceCandidates = { "maren-kest": ["references/maren-kest/candidates/preview-1.png"], "the-chorister": ["references/the-chorister/candidates/preview-1.png"] };
    h.bundle.stagedReferences = { "look--maren-kest": "artifacts/silk.png", "look--the-chorister": "artifacts/wool.png", "master-look": "incoming/master-look/look.png" };
    const kit = h.bundle.referenceKits.find(entry => entry.sheetId === "maren-kest")!;
    kit.looks = [{ id: "lk_gold", file: "looks/gold.png", closeFile: "looks/gold-close.png", kind: "costume", name: "Gold on gold", prompt: "Gold silk to the floor.", acceptedAt: NOW() }];
    assert.ok(((await h.retrieval.call(token, "list_references", { limit: 20 })).result as ArkeTargetReadPage).total > 1_000, "the whole library runs past a thousand rows");

    const items: Array<Record<string, unknown>> = [];
    const kitPage = async (cursor?: string) => {
      const read = await h.retrieval.call(token, "list_references", { sheetId: "maren-kest", limit: 20, ...(cursor ? { cursor } : {}) });
      items.push(...((read.result as ArkeTargetReadPage).items as Array<Record<string, unknown>>));
      return read;
    };
    let last = await kitPage();
    while (last.receipt.nextCursor) last = await kitPage(last.receipt.nextCursor);
    assert.deepEqual(last.receipt.target, { requirement: "references", id: "sheet:maren-kest" });
    assert.equal(last.receipt.complete, true);
    assert.equal(last.receipt.observedRevisionOrDigest, referenceKitFence(h.bundle, "maren-kest"));
    const pictures = items.filter(item => item.kind === "picture") as Array<{ label: string; viewImage: { kind: string; file: string } }>;
    assert.ok(items.findIndex(item => item.kind === "kit") > items.findIndex(item => item.kind === "picture"), "pictures come before the kit's long record");
    assert.deepEqual(pictures.find(picture => picture.label === 'Look "Gold on gold" (costume, lk_gold)')?.viewImage, { kind: "reference", file: "references/maren-kest/looks/gold.png" });
    assert.ok(pictures.some(picture => picture.viewImage.file === "references/maren-kest/looks/gold-close.png" && /close view/.test(picture.label)));
    assert.deepEqual(pictures.find(picture => picture.label === "Main photo")?.viewImage.file, "references/maren-kest/head-front.png");
    assert.equal(new Set(pictures.map(picture => picture.viewImage.file)).size, pictures.length, "each picture once");
    assert.deepEqual(items.filter(item => item.kind === "take").map(item => (item.take as Take).id), mine.map(one => one.id).sort());
    assert.deepEqual(items.filter(item => item.kind === "take").map(item => (item.viewImage as { file: string }).file).sort(),
      mine.map(one => `references/maren-kest/takes/${one.id}/${one.media}`).sort());
    assert.deepEqual(items.filter(item => item.kind === "review").map(item => (item.review as { takeId: string }).takeId), [mine[1]!.id]);
    assert.deepEqual(items.filter(item => item.kind === "reference-candidate").map(item => item.viewImage), [{ kind: "reference", file: "references/maren-kest/candidates/preview-1.png" }]);
    assert.deepEqual(items.filter(item => item.kind === "staged-reference").map(item => item.key), ["look--maren-kest"]);

    // Fenced on that kit alone: another kit, a prop or a world picture can change while it is read.
    const first = await h.retrieval.call(token, "list_references", { sheetId: "maren-kest", limit: 1 });
    const next = (first.result as ArkeTargetReadPage).nextCursor!;
    await assert.rejects(h.retrieval.call(token, "list_references", { sheetId: "the-chorister", limit: 1, cursor: next }), /different target/);
    await assert.rejects(h.retrieval.call(token, "list_references", { limit: 1, cursor: next }), /different target/);
    h.bundle.referenceTakes.push(take("the-chorister", 9_999));
    h.bundle.stagedReferences["master-look"] = "incoming/master-look/other.png";
    h.bundle.props = [{ id: newId("prop"), name: "Ladle", states: [] }];
    assert.equal((await h.retrieval.call(token, "list_references", { sheetId: "maren-kest", limit: 1, cursor: next })).receipt.observedRevisionOrDigest,
      first.receipt.observedRevisionOrDigest);
    kit.styleOverride = "Ink and wash";
    await assert.rejects(h.retrieval.call(token, "list_references", { sheetId: "maren-kest", limit: 1, cursor: next }), /changed while it was being read/);
    h.bundle.referenceTakes.push(take("maren-kest", 3));
    assert.notEqual(referenceKitFence(h.bundle, "maren-kest"), last.receipt.observedRevisionOrDigest, "a new take of the kit stales its read");

    const none = await h.retrieval.call(token, "list_references", { sheetId: "the-weigh-house" });
    assert.equal(none.receipt.status, "empty"); assert.equal(none.receipt.complete, true);
    await assert.rejects(h.retrieval.call(token, "list_references", { sheetId: "maren-kest", propId: h.bundle.props[0]!.id }), /propId or sheetId, not both/);
    await assert.rejects(h.retrieval.call(token, "list_references", { sheetId: "../maren-kest" }), /sheetId must be/);
  });

  // A look Arke proposes rides the pictures one made on the page does (issue 3473), so its read of
  // the kit says which look stands for the body: on the record, and on the picture it would open.
  it("reads a kit's body reference on its record and on that look's picture", async () => {
    const h = await harness({ withIndex: false }), token = h.mint().token;
    const kit = h.bundle.referenceKits.find(entry => entry.sheetId === "maren-kest")!;
    kit.looks = [{ id: "lk_figure", file: "looks/figure.png", kind: "costume", name: "Grey dress", prompt: "A plain grey dress.", acceptedAt: NOW() },
      { id: "lk_gold", file: "looks/gold.png", kind: "costume", name: "Gold on gold", prompt: "Gold silk to the floor.", acceptedAt: NOW() }];
    const labels = async () => {
      const items = ((await h.retrieval.call(token, "list_references", { sheetId: "maren-kest", limit: 50 })).result as ArkeTargetReadPage).items as Array<Record<string, unknown>>;
      return { looks: items.filter(item => item.kind === "picture").map(item => String(item.label)).filter(label => label.startsWith("Look ")),
        named: (items.find(item => item.kind === "kit")!.kit as { bodyReference?: string }).bodyReference };
    };
    assert.deepEqual(await labels(), { looks: ['Look "Grey dress" (costume, lk_figure)', 'Look "Gold on gold" (costume, lk_gold)'], named: undefined }, "a kit from before the field reads as it did");
    kit.bodyReference = "lk_figure";
    assert.deepEqual(await labels(), { looks: ['Look "Grey dress" (costume, lk_figure, body reference)', 'Look "Gold on gold" (costume, lk_gold)'], named: "lk_figure" });
  });

  // Asked for one costume, Arke had to read the character's whole kit for the look card, and the
  // kit held 401 entries: every look take keeps its whole prompt, which repeats the character's
  // sheet, and again in its request, so each take ran to three or four record chunks. Arke read a
  // tenth and put up no card (issue 3464). Here four hundred such takes, three hundred of them
  // turned down, beside a dozen saved looks: the whole read is some 4.8 million characters over
  // four hundred pages, the brief one some 315 thousand over eleven.
  it("reads a kit of four hundred long takes brief, in a few pages, fenced exactly as the whole read", async () => {
    const h = await harness({ withIndex: false }), token = h.mint().token;
    const sheet = "The tide-caller of the salt quarter, who keeps the bells and reads the weather off the slack water; tall, braided, grey-eyed, a scar along the left jaw. ".repeat(30);
    const kit = h.bundle.referenceKits.find(entry => entry.sheetId === "maren-kest")!;
    const main = "references/maren-kest/head-front.png", figure = "references/maren-kest/looks/look-0.png";
    kit.looks = Array.from({ length: 12 }, (_, n) => ({ id: `lk_${n}`, file: `looks/look-${n}.png`, kind: "costume" as const, name: `Look ${n}`, prompt: "A long grey coat over a linen shift.", acceptedAt: NOW() }));
    kit.bodyReference = "lk_0";
    const takes: Take[] = Array.from({ length: 400 }, (_, n) => {
      const prompt = `Painterly, tidal, restrained. Maren Kest — ${sheet}. Look ${n}: a coat for the council.`;
      return { id: newId("tk") as Take["id"], jobId: newId("jb") as Take["jobId"], coversShots: [], kind: "look", reference: { sheetId: "maren-kest" }, provider: "fal", model: "fal-ai/gpt-image-2/edit",
        provenance: { canonRevision: 412, sheets: { "maren-kest": 14 }, artDirectionVersion: 3 }, prompt, references: [main, figure],
        params: { prompt, references: [main, figure], referenceRoles: [{ file: main, role: "identity" }, { file: figure, role: "body" }],
          output: { width: 1024, height: 1536, aspect: "2:3" }, lookKind: "costume", lookPrompt: `Look ${n}: a coat for the council`, artDirection: { version: 3, source: "world", transport: "text", identityTransport: "image" },
          provenance: { canonRevision: 412, sheets: { "maren-kest": 14 }, artDirectionVersion: 3, anchorFile: "head-front.png" } },
        cost: { estimatedMicroUsd: 40_000, actualMicroUsd: 40_000 }, dispatchedAt: NOW(), completedAt: NOW(), media: "image-1.png" };
    });
    h.bundle.referenceTakes = takes;
    h.bundle.referenceReviews = takes.slice(0, 300).map(take => ({ ts: NOW(), takeId: take.id, decision: "reject" as const, by: "author" }));
    // As Arke reads: twenty to a page, every cursor followed, each page as the harness hands it on.
    const read = async (detail?: "brief", scope: Record<string, unknown> = { sheetId: "maren-kest" }) => {
      const items: Array<Record<string, unknown>> = [];
      let cursor: string | undefined, pages = 0, chars = 0, last;
      do {
        last = await h.retrieval.call(token, "list_references", { ...scope, limit: 20, ...(detail ? { detail } : {}), ...(cursor ? { cursor } : {}) });
        items.push(...((last.result as ArkeTargetReadPage).items as Array<Record<string, unknown>>));
        chars += JSON.stringify(last.result, null, 2).length;
        cursor = last.receipt.nextCursor ?? undefined;
        pages++;
      } while (cursor);
      return { items, pages, chars, receipt: last.receipt };
    };
    // The whole read is not followed here: four hundred pages of it take the suite twenty seconds.
    // Its first page says how many rows it runs to, each take cut into record chunks.
    const whole = await h.retrieval.call(token, "list_references", { sheetId: "maren-kest", limit: 20 });
    assert.ok((whole.result as ArkeTargetReadPage).total > 1_500, "three or four rows a take");
    const brief = await read("brief");
    assert.ok(brief.pages <= 12, `the brief read took ${brief.pages} pages`);
    assert.ok(brief.chars <= 330_000, `the brief read: ${brief.chars} characters`);

    // The same kit, fenced as the whole read, so a look or view card may cite either.
    assert.equal(brief.receipt.complete, true);
    assert.deepEqual(brief.receipt.target, whole.receipt.target);
    assert.equal(brief.receipt.observedRevisionOrDigest, whole.receipt.observedRevisionOrDigest);
    assert.equal(brief.receipt.observedRevisionOrDigest, referenceKitFence(h.bundle, "maren-kest"));
    // Every take, in the order the whole read gives them.
    const briefTakes = brief.items.filter(item => item.kind === "take");
    assert.deepEqual(briefTakes.map(item => (item.take as Take).id), takes.map(take => take.id).sort(), "the same takes, less of each");
    // Each says which take it is and how to see it, and names what it left out.
    const first = briefTakes[0]!, take = takes.find(one => one.id === (first.take as Take).id)!;
    assert.deepEqual(first.take, { id: take.id, kind: "look", dispatchedAt: NOW(), media: "image-1.png" }, "a kit's own read needs no owner on each take");
    assert.deepEqual(first.viewImage, { kind: "reference", file: `references/maren-kest/takes/${take.id}/image-1.png` });
    assert.deepEqual(first.omitted, ["jobId", "coversShots", "reference", "provider", "model", "provenance", "prompt", "references", "params", "cost", "completedAt"]);
    assert.ok(briefTakes.every(item => Object.keys(item.take as object).every(field => ["id", "kind", "media", "dispatchedAt"].includes(field)) &&
      (item.omitted as string[]).includes("prompt") && (item.omitted as string[]).includes("params")));
    assert.ok(brief.items.some(item => item.kind === "picture" && String(item.label).includes("body reference")));
    assert.equal(brief.items.filter(item => item.kind === "review").length, 300);

    // Read beyond the kit, a brief take keeps whose it is and gives its own picture, which the
    // whole library's rows never carried (codex on PR 3493), and it still reads in a few pages.
    const beyond = await read("brief", {});
    const beyondTakes = beyond.items.filter(item => item.kind === "take");
    assert.equal(beyondTakes.length, 400);
    assert.ok(beyondTakes.every(item => (item.take as Take).reference?.sheetId === "maren-kest" &&
      (item.viewImage as { file: string }).file === `references/maren-kest/takes/${(item.take as Take).id}/image-1.png`));
    assert.ok(beyond.pages <= 13 && beyond.chars <= 360_000, `the whole library brief: ${beyond.pages} pages, ${beyond.chars} characters`);

    // The pictures, the kit's record, its reviews and the rest are the whole read's, row for row,
    // here on a kit of six takes the whole read can follow cheaply.
    h.bundle.referenceTakes = takes.slice(0, 6);
    h.bundle.referenceReviews = h.bundle.referenceReviews.slice(0, 2);
    const [small, smallBrief] = [await read(), await read("brief")];
    const takeChunk = (item: Record<string, unknown>) => item.kind === "record-chunk" && String(item.recordKey).startsWith("take:");
    assert.deepEqual(smallBrief.items.filter(item => item.kind !== "take"), small.items.filter(item => !takeChunk(item) && item.kind !== "take"));
    assert.deepEqual(smallBrief.items.filter(item => item.kind === "take").map(item => (item.take as Take).id),
      [...new Set(small.items.flatMap(item => takeChunk(item) ? [String(item.recordKey).slice("take:".length)] : []))]);
    assert.equal(smallBrief.receipt.observedRevisionOrDigest, small.receipt.observedRevisionOrDigest);

    // A brief page is filled by its size: twenty, or none, asks for the most it holds; fewer is honoured.
    const page = async (args: Record<string, unknown>) => (await h.retrieval.call(token, "list_references", { sheetId: "maren-kest", detail: "brief", ...args })).result as ArkeTargetReadPage;
    assert.equal((await page({})).items.length, (await page({ limit: 20 })).items.length);
    assert.ok((await page({})).items.length > 20);
    assert.equal((await page({ limit: 3 })).items.length, 3);
    // A cursor from a brief page carries on in that read.
    const next = (await page({ limit: 3 })).nextCursor!;
    assert.equal((await page({ limit: 3, cursor: next })).items.length, 3);
    // The whole library reads brief too, and keeps its own fence.
    const library = await h.retrieval.call(token, "list_references", { detail: "brief", limit: 1 });
    assert.equal(library.receipt.observedRevisionOrDigest, (await h.retrieval.call(token, "list_references", { limit: 1 })).receipt.observedRevisionOrDigest);
    await assert.rejects(h.retrieval.call(token, "list_references", { sheetId: "maren-kest", detail: "full" }), /detail may only be brief/);
  });

  // The owner's film had 805 rows of takes, and past the reviews and choices every row is a take
  // with its whole prompt: no turn could finish the read (issue 3380, SPEC-041 R-129, R-131). A card
  // on one scene reads that scene's share, here beside another scene's three hundred long takes.
  it("reads one scene's takes alone, with their reviews and its shots' choices, and fences that scene alone", async () => {
    const h = await harness({ withIndex: false }), token = h.mint().token;
    const production = h.bundle.productions.find(candidate => candidate.meta.id === "saltlight")!;
    const own = production.takes.map(take => take.id).sort();
    assert.ok(production.takes.every(take => take.coversShots.every(shotId => ["sh_12", "sh_13"].includes(shotId))), "the fixture's takes are all scene sc_04's");
    const take = (shotId: string, over: Partial<Take> = {}): Take => ({ id: newId("tk") as Take["id"], coversShots: [shotId], kind: "clip", provider: "fal", model: "test-video",
      provenance: { canonRevision: 1, sheets: {} }, prompt: "The tide comes in over the slack water, and the bell rings under it. ".repeat(30), references: [], params: {},
      cost: { estimatedMicroUsd: 0, actualMicroUsd: 0 }, dispatchedAt: NOW(), media: "clip.mp4", ...over });
    const theirs = Array.from({ length: 300 }, (_, n) => take(n % 2 === 0 ? "sh_20" : "sh_21"));
    production.takes = [...production.takes, ...theirs];
    production.reviews = [...production.reviews, { ts: NOW(), takeId: theirs[1]!.id, shotId: "sh_21", decision: "reject", by: "author", citation: { sheet: "maren-kest", field: "Look" } }];
    production.selections = { ...production.selections, sh_20: { acceptedTakeId: theirs[0]!.id, trimInSec: 0 } };
    assert.ok(((await h.retrieval.call(token, "list_takes", { productionId: "saltlight", limit: 20 })).result as ArkeTargetReadPage).total > 300);

    const items: Array<Record<string, unknown>> = [];
    const scenePage = async (cursor?: string) => {
      const read = await h.retrieval.call(token, "list_takes", { productionId: "saltlight", sceneId: "sc_04", limit: 20, ...(cursor ? { cursor } : {}) });
      items.push(...((read.result as ArkeTargetReadPage).items as Array<Record<string, unknown>>));
      return read;
    };
    let last = await scenePage(), pages = 1;
    while (last.receipt.nextCursor) { last = await scenePage(last.receipt.nextCursor); pages++; }
    assert.deepEqual(last.receipt.target, { requirement: "takes", id: "saltlight:sc_04" });
    assert.equal(last.receipt.complete, true);
    assert.ok(pages <= 2, `one scene's read took ${pages} pages`);
    assert.equal(last.receipt.observedRevisionOrDigest, takesReadFence(h.bundle, "saltlight:sc_04"));
    assert.deepEqual(items.filter(item => item.kind === "take").map(item => (item.take as Take).id), own, "every take made for its shots, and none of another scene's");
    assert.ok(items.filter(item => item.kind === "take").every(item => "imageSources" in item && "checks" in item), "each take row is the whole read's");
    assert.deepEqual(items.filter(item => item.kind === "review").map(item => (item.review as { takeId: string }).takeId).sort(),
      production.reviews.filter(review => own.includes(review.takeId)).map(review => review.takeId).sort());
    assert.deepEqual(items.filter(item => item.kind === "selection").map(item => item.shotId), ["sh_12"]);

    // Fenced on that scene alone: another scene's take can land while it is read, and its own cannot.
    const first = await h.retrieval.call(token, "list_takes", { productionId: "saltlight", sceneId: "sc_04", limit: 1 });
    const next = (first.result as ArkeTargetReadPage).nextCursor!;
    await assert.rejects(h.retrieval.call(token, "list_takes", { productionId: "saltlight", sceneId: "sc_06", limit: 1, cursor: next }), /different target/);
    await assert.rejects(h.retrieval.call(token, "list_takes", { productionId: "saltlight", limit: 1, cursor: next }), /different target/);
    production.takes.push(take("sh_20"));
    production.selections = { ...production.selections, sh_21: { acceptedTakeId: theirs[1]!.id, trimInSec: 0 } };
    assert.equal((await h.retrieval.call(token, "list_takes", { productionId: "saltlight", sceneId: "sc_04", limit: 1, cursor: next })).receipt.observedRevisionOrDigest,
      first.receipt.observedRevisionOrDigest);
    production.takes.push(take("sh_13"));
    await assert.rejects(h.retrieval.call(token, "list_takes", { productionId: "saltlight", sceneId: "sc_04", limit: 1, cursor: next }), /changed while it was being read/);
    assert.notEqual(takesReadFence(h.bundle, "saltlight:sc_04"), last.receipt.observedRevisionOrDigest, "a new take of the scene stales its read");

    // A shot's read is checked on its own fence, not as though it were a production with no takes.
    const shot = await h.retrieval.call(token, "list_takes", { productionId: "saltlight", shotId: "sh_12" });
    assert.equal(shot.receipt.observedRevisionOrDigest, takesReadFence(h.bundle, "saltlight:sh_12"));
    assert.notEqual(takesReadFence(h.bundle, "saltlight:sh_12"), takesReadFence(h.bundle, "no-such-production"));

    const none = await h.retrieval.call(token, "list_takes", { productionId: "saltlight", sceneId: "sc_02" });
    assert.equal(none.receipt.status, "empty"); assert.equal(none.receipt.complete, true);
    // Marked with its scope: a build that checks it as a production with no takes finds it changed, never current.
    assert.notEqual(none.receipt.observedRevisionOrDigest, takesFence(undefined));
    await assert.rejects(h.retrieval.call(token, "list_takes", { productionId: "saltlight", sceneId: "sc_04", shotId: "sh_12" }), /sceneId or shotId, not both/);
    await assert.rejects(h.retrieval.call(token, "list_takes", { productionId: "saltlight", sceneId: "sh_12" }), /sceneId must be a scene id/);
    await assert.rejects(h.retrieval.call(token, "list_takes", { productionId: "saltlight", shotId: "sc_04" }), /shotId must be a shot id/);
  });

  // Every row carried its take's whole compiled prompt and request, and each board segment its
  // pass's: one scene of seventeen boards read as some seventy pages, and Arke stopped before it
  // reached a single segment's id to accept (issue 3406).
  it("reads a scene's takes brief, without prompts or requests, fenced exactly as the whole read", async () => {
    const h = await harness({ withIndex: false }), token = h.mint().token;
    const production = h.bundle.productions.find(candidate => candidate.meta.id === "saltlight")!;
    const long = "The tide comes in over the slack water, and the bell rings under it. ".repeat(60);
    production.takes = production.takes.map(take => ({ ...take, prompt: long, params: { ...take.params, note: long } }));
    const read = async (detail?: "brief") => {
      const items: Array<Record<string, unknown>> = [];
      let cursor: string | undefined, pages = 0, last;
      do {
        last = await h.retrieval.call(token, "list_takes", { productionId: "saltlight", sceneId: "sc_04", limit: 20, ...(detail ? { detail } : {}), ...(cursor ? { cursor } : {}) });
        items.push(...((last.result as ArkeTargetReadPage).items as Array<Record<string, unknown>>));
        cursor = last.receipt.nextCursor ?? undefined;
        pages++;
      } while (cursor);
      return { items, pages, receipt: last.receipt, takes: items.filter(item => item.kind === "take") };
    };
    const whole = await read(), brief = await read("brief");
    assert.equal(brief.receipt.complete, true);
    assert.equal(brief.receipt.observedRevisionOrDigest, whole.receipt.observedRevisionOrDigest, "a card may cite either");
    assert.equal(brief.receipt.observedRevisionOrDigest, takesReadFence(h.bundle, "saltlight:sc_04"));
    assert.deepEqual(brief.takes.map(item => (item.take as Take).id), whole.takes.map(item => (item.take as Take).id), "the same takes, less of each");
    assert.ok(brief.takes.every(item => { const take = item.take as Record<string, unknown>;
      return !("prompt" in take) && !("params" in take) && "coversShots" in take && "checks" in item && "imageSources" in item; }));
    assert.ok(brief.takes.every(item => JSON.stringify(item.omitted) === JSON.stringify(["prompt", "params"])), "each row says what it left out");
    assert.deepEqual(brief.items.filter(item => item.kind !== "take"), whole.items.filter(item => item.kind !== "take"), "reviews and choices unchanged");
    assert.ok(JSON.stringify(brief.items).length * 2 < JSON.stringify(whole.items).length && brief.pages <= whole.pages);
    await assert.rejects(h.retrieval.call(token, "list_takes", { productionId: "saltlight", sceneId: "sc_04", detail: "full" }), /detail/);
  });

  // Takes and choices key by bare shot id, and two scenes drafted before ids were minted
  // production-wide can share one (issue 3380). An accept clears every choice that continued the
  // take it replaces, wherever it is, so the share follows the take graph past the scene's shots.
  it("follows a scene's takes to what continues them and to the choices that name them", async () => {
    const h = await harness({ withIndex: false }), token = h.mint().token;
    const production = h.bundle.productions.find(candidate => candidate.meta.id === "saltlight")!;
    const chosen = production.selections["sh_12"]!.acceptedTakeId!;
    const continued: Take = { ...production.takes.find(take => take.id === chosen)!, id: newId("tk") as Take["id"], coversShots: ["sh_21"], continuedFrom: chosen as Take["id"] };
    const unrelated: Take = { ...continued, id: newId("tk") as Take["id"], coversShots: ["sh_22"] };
    delete unrelated.continuedFrom;
    production.takes = [...production.takes, continued, unrelated];
    production.selections = { ...production.selections, sh_21: { acceptedTakeId: continued.id, trimInSec: 0 }, sh_22: { acceptedTakeId: unrelated.id, trimInSec: 0 } };
    let cursor: string | null = null;
    const items: Array<Record<string, unknown>> = [];
    do {
      const read = await h.retrieval.call(token, "list_takes", { productionId: "saltlight", sceneId: "sc_04", ...(cursor ? { cursor } : {}) });
      items.push(...((read.result as ArkeTargetReadPage).items as Array<Record<string, unknown>>));
      cursor = read.receipt.nextCursor ?? null;
    } while (cursor);
    const takes = items.filter(item => item.kind === "take").map(item => (item.take as Take).id);
    assert.ok(takes.includes(continued.id), "the take that continues the scene's chosen footage");
    assert.ok(!takes.includes(unrelated.id), "and not a take that only another scene's shot holds");
    assert.deepEqual(items.filter(item => item.kind === "selection").map(item => item.shotId).sort(), ["sh_12", "sh_21"]);
  });
});

describe("leased retrieval", () => {
  it("pages derived readiness with a receipt for every scene and refuses a changed checklist", async () => {
    const h = await harness(), token = h.mint().token;
    const production = h.bundle.productions.find(p => p.meta.id === "saltlight")!;
    let cursor: string | null = null, rows = 0;
    do {
      const read = await h.retrieval.call(token, "get_readiness", { productionId: "saltlight", limit: 1, ...(cursor ? {cursor} : {}) });
      const page = read.result as { items: unknown[]; complete: boolean; nextCursor: string | null };
      rows += page.items.length; cursor = page.nextCursor;
      assert.equal(read.receipt.tool,"target-read");
      assert.deepEqual(read.receipt.target,{requirement:"readiness",id:"saltlight"});
      assert.equal(read.receipt.complete,page.complete); assert.equal(page.complete,cursor === null);
      assert.ok(read.receipt.observedRevisionOrDigest);
    } while (cursor);
    assert.equal(rows,1 + production.scenes.length);
    const first = await h.retrieval.call(token,"get_readiness",{productionId:"saltlight",limit:1});
    const nextCursor = (first.result as { nextCursor: string }).nextCursor;
    production.scenes[0]!.script = {blocks:[{id:"blk_new",kind:"action",text:"A new script."}]};
    await assert.rejects(() => h.retrieval.call(token,"get_readiness",{productionId:"saltlight",cursor:nextCursor}),/changed while it was being read/);
    const absent = await h.retrieval.call(token,"get_readiness",{productionId:"absent"});
    assert.equal(absent.receipt.status,"empty"); h.index?.close();
  });
  it("searches canon and records what it consulted", async () => {
    const h = await harness();
    const { result, receipt } = await h.retrieval.call(h.mint().token, "search_canon", {
      query: "tide calling",
    });

    assert.equal(receipt.tool, "search-canon");
    assert.equal(receipt.status, "complete");
    assert.equal(receipt.runId, h.runId);
    assert.ok(receipt.searchedCount! > 0, "and says how many entries it searched");
    assert.ok(
      receipt.consulted.some((c) => c.ref.kind === "canon" && c.ref.entryId === "CANON-002"),
      "the entry it found is named in the receipt, at the revision it was read at",
    );
    for (const c of receipt.consulted) assert.match(c.contentHash, /^sha256:[0-9a-f]{64}$/);
    assert.ok((result as { floorCleared: boolean }).floorCleared);
    h.index?.close();
  });

  it("searches sheets so the Studio can ask whether somebody already exists", async () => {
    const h = await harness();
    const { receipt } = await h.retrieval.call(h.mint().token, "search_sheets", { query: "Maren Kest" });
    assert.equal(receipt.tool, "search-sheets");
    assert.equal(receipt.status, "complete");
    assert.ok(receipt.consulted.some((c) => c.ref.kind === "sheet" && c.ref.sheetId === "maren-kest"));
    h.index?.close();
  });

  it("searches the production's own sheets from inside it, so a place its card just wrote is found (issue 3181)", async () => {
    // A "New location" card in a production thread writes a sheet that belongs to the production.
    // The next turn's search ran as though from the world, which leaves every production's sheets
    // out, and Arke told the author the place it had just written did not exist.
    const h = await harness({
      addSheets: (bundle) => {
        const place = bundle.sheets.find((s) => s.type === "location")!;
        return [{
          ...place,
          id: "the-vi-rooftop",
          name: "The VI Rooftop",
          region: "Victoria Island",
          production: "saltlight",
          sections: [{ heading: "Look", body: "A rooftop terrace at sunset, forty guests at dressed tables." }],
        }];
      },
    });
    const search = async (productionId?: string) => {
      const lease = h.leases.mint({
        worldId: h.bundle.meta.worldId,
        conversationId: h.conversationId,
        runId: h.runId,
        ...(productionId !== undefined ? { productionId } : {}),
      });
      const { receipt } = await h.retrieval.call(lease.token, "search_sheets", { query: "The VI Rooftop", kind: "location" });
      return { receipt, found: receipt.consulted.some((c) => c.ref.kind === "sheet" && c.ref.sheetId === "the-vi-rooftop") };
    };
    const places = h.bundle.sheets.filter((s) => s.type === "location" && s.production === undefined).length;

    const inside = await search("saltlight");
    assert.equal(inside.receipt.status, "complete");
    assert.ok(inside.found, "the production's own place comes back");
    assert.equal(inside.receipt.searchedCount, places + 1, "and is counted in what was searched");

    const world = await search();
    assert.equal(world.found, false, "a world thread does not see a production's place");
    assert.equal(world.receipt.searchedCount, places);

    assert.equal((await search("the-ledger-of-nights")).found, false, "nor does another production's thread");
    h.index?.close();
  });

  it("reads a production whole: season direction, episodes with promises, the scene index", async () => {
    // Round 3 (2026-08-22): an episode thread asked for its season and got nothing — no tool
    // served production records at all, and the model said so out loud mid-draft.
    const h = await harness();
    const { result, receipt } = await h.retrieval.call(h.mint().token, "get_production", { id: "saltlight" });
    assert.equal(receipt.tool, "get-production");
    assert.equal(receipt.status, "complete");
    const record = result as { id: string; episodes: unknown[]; scenes: { id: string; shots: number }[] };
    assert.equal(record.id, "saltlight");
    assert.ok(Array.isArray(record.episodes));
    assert.ok(record.scenes.some((s) => s.id === "sc_04" && s.shots > 0), "the scene index counts shots");
    assert.equal(receipt.consulted.length, 0, "context, not evidence — nothing here is quotable");
    h.index?.close();
  });

  it("describes an action through the lease, with a receipt that is not a world check", async () => {
    const h = await harness();
    const { result, receipt } = await h.retrieval.call(h.mint().token, "describe_action", { kind: "prop-authoring" });
    assert.equal(receipt.tool, "describe-action");
    assert.equal(receipt.status, "complete");
    assert.equal(receipt.consulted.length, 0, "it read nothing in the world");
    assert.equal((result as { example: { kind: string } }).example.kind, "prop-authoring");

    const unknown = await h.retrieval.call(h.mint().token, "describe_action", { kind: "delete-everything" });
    assert.equal(unknown.receipt.status, "empty");
    h.index?.close();
  });

  it("reads a craft skill through the lease, naming its version on the receipt (design turn 286)", async () => {
    const h = await harness();
    const { result, receipt } = await h.retrieval.call(h.mint().token, "read_skill", { id: "continuity-across-cuts" });
    assert.equal(receipt.tool, "read-skill");
    assert.equal(receipt.status, "complete");
    assert.equal(receipt.consulted.length, 0, "it read nothing in the world");
    assert.match(receipt.querySummary ?? "", /continuity-across-cuts@v\d+/, "a judgement can be traced to the guidance behind it");
    const read = result as { id: string; version: number; body: string };
    assert.equal(read.id, "continuity-across-cuts");
    assert.match(read.body, /Two still frames cannot show movement/);
    assert.ok(HIDDEN_RECEIPT_TOOLS.has(receipt.tool), "kept, but never shown beside the reply as a check");

    const unknown = await h.retrieval.call(h.mint().token, "read_skill", { id: "how-to-win-an-oscar" });
    assert.equal(unknown.receipt.status, "empty");
    assert.deepEqual((unknown.result as { skills: string[] }).skills, CRAFT_SKILLS.map((skill) => skill.id), "and says which skills there are");
    h.index?.close();
  });

  it("a production that is not there is an honest empty, not a failure", async () => {
    const h = await harness();
    const { result, receipt } = await h.retrieval.call(h.mint().token, "get_production", { id: "nope" });
    assert.equal(receipt.status, "empty");
    assert.deepEqual(result, { found: false, id: "nope" });
    h.index?.close();
  });

  it("lists productions — the arm round 3 found missing from the leased surface", async () => {
    const h = await harness();
    const { result, receipt } = await h.retrieval.call(h.mint().token, "list_entities", { kind: "production" });
    assert.equal(receipt.status, "complete");
    const rows = (result as { entities: { id: string }[] }).entities;
    assert.ok(rows.some((r) => r.id === "saltlight"), "the fixture production is on the page");
    h.index?.close();
  });

  it("records an honest empty when a search runs and finds nothing", async () => {
    const h = await harness();
    const { receipt } = await h.retrieval.call(h.mint().token, "search_sheets", {
      query: "zzzzqqq nobody",
    });
    assert.equal(receipt.status, "empty");
    assert.ok(receipt.searchedCount! > 0, "it did look, and says how widely");
    h.index?.close();
  });

  it("says unavailable, not empty, when it could not look at all", async () => {
    const h = await harness({ withIndex: false });
    const { result, receipt } = await h.retrieval.call(h.mint().token, "search_sheets", {
      query: "Maren Kest",
    });
    assert.equal(
      receipt.status,
      "unavailable",
      "'I found nothing' and 'I could not look' must not be the same receipt",
    );
    assert.equal((result as { unavailable: boolean }).unavailable, true);
  });

  it("still reads a named entry directly when the index is down (§9.4)", async () => {
    const h = await harness({ withIndex: false });
    const { receipt } = await h.retrieval.call(h.mint().token, "get_entry", { id: "CANON-002" });
    assert.equal(receipt.status, "complete");
    assert.equal(receipt.consulted[0]!.ref.kind, "canon");
  });

  it("reports a missing entry as empty rather than failing the turn", async () => {
    const h = await harness();
    const { result, receipt } = await h.retrieval.call(h.mint().token, "get_entry", { id: "CANON-999" });
    assert.equal(receipt.status, "empty");
    assert.deepEqual(receipt.consulted, []);
    assert.equal((result as { found: boolean }).found, false);
    h.index?.close();
  });

  it("bounds every result set, however much is asked for", async () => {
    const h = await harness();
    const { result } = await h.retrieval.call(h.mint().token, "list_entities", {
      kind: "character",
      limit: 5_000,
    });
    const entities = (result as { entities: unknown[] }).entities;
    assert.ok(entities.length <= 20, "the hard maximum holds regardless of the request");
    h.index?.close();
  });

  it("leaves retired entities out of a listing", async () => {
    const h = await harness();
    const { result } = await h.retrieval.call(h.mint().token, "list_entities", { kind: "canon" });
    const ids = (result as { entities: Array<{ id: string }> }).entities.map((e) => e.id);
    assert.ok(ids.length > 0);
    h.index?.close();
  });

  it("refuses a tool that is not on the surface", async () => {
    const h = await harness();
    await assert.rejects(() => h.retrieval.call(h.mint().token, "commit", {}));
    h.index?.close();
  });

  it("refuses every call once the world has changed underneath it", async () => {
    const h = await harness();
    const token = h.mint().token;
    assert.ok(await h.retrieval.call(token, "get_entry", { id: "CANON-002" }));

    h.state.world = "some-other-world";

    await assert.rejects(
      () => h.retrieval.call(token, "get_entry", { id: "CANON-002" }),
      (err: unknown) => err instanceof LeaseDeniedError && err.failure === "world-changed",
    );
    h.index?.close();
  });

  it("pages a 200-block script without first-N truncation and issues completeness only at the end", async () => {
    const h = await harness();
    const production = h.bundle.productions.find((entry) => entry.meta.id === "saltlight")!;
    const scene = production.scenes.find((entry) => entry.id === "sc_04")!;
    scene.script = {
      blocks: Array.from({ length: 200 }, (_, index) => ({
        id: `blk_line-${String(index).padStart(3, "0")}`,
        kind: "action" as const,
        text: `Line ${index}`,
      })),
    };
    const token = h.mint().token;
    const seen: string[] = [];
    let cursor: string | null | undefined;
    let calls = 0;
    do {
      const { result, receipt } = await h.retrieval.call(token, "get_scene_script", {
        productionId: "saltlight",
        sceneId: "sc_04",
        limit: 20,
        ...(cursor ? { cursor } : {}),
      });
      const page = result as { items: Array<{ id: string }>; nextCursor: string | null; complete: boolean };
      seen.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor;
      calls += 1;
      assert.equal(receipt.tool, "target-read");
      assert.equal(receipt.target?.requirement, "scenes");
      assert.equal(receipt.complete, cursor === null);
      assert.equal(receipt.nextCursor, cursor);
    } while (cursor !== null);

    assert.equal(calls, 10);
    assert.equal(seen.length, 200);
    assert.equal(new Set(seen).size, 200);
    h.index?.close();
  });

  it("rejects a page cursor when the fenced target changes", async () => {
    const h = await harness();
    const scene = h.bundle.productions.find((entry) => entry.meta.id === "saltlight")!.scenes.find((entry) => entry.id === "sc_04")!;
    scene.script = {
      blocks: Array.from({ length: 3 }, (_, index) => ({ id: `blk_row-${index}`, kind: "action" as const, text: `Before ${index}` })),
    };
    const token = h.mint().token;
    const first = await h.retrieval.call(token, "get_scene_script", {
      productionId: "saltlight",
      sceneId: "sc_04",
      limit: 1,
    });
    const cursor = (first.result as { nextCursor: string }).nextCursor;
    scene.script.blocks[1]!.text = "Changed between pages";

    await assert.rejects(
      () => h.retrieval.call(token, "get_scene_script", {
        productionId: "saltlight",
        sceneId: "sc_04",
        cursor,
      }),
      /changed while it was being read/,
    );
    h.index?.close();
  });

  it("withholds a shot citation for both occurrences of an ambiguous script ID (#3851)", async () => {
    const h = await harness();
    const scene = h.bundle.productions.find(p => p.meta.id === "saltlight")!.scenes.find(s => s.id === "sc_04")!;
    scene.script = { blocks: [
      { kind: "dialogue", id: "blk_same", speaker: "maren-kest", text: "Wait." },
      { kind: "dialogue", id: "blk_same", speaker: "tomas", text: "Wait." },
    ] };
    const { result } = await h.retrieval.call(h.mint().token, "get_scene", { productionId: "saltlight", sceneId: scene.id });
    const page = result as { items: Array<{ kind?: string; citation?: unknown }> };
    assert.deepEqual(page.items.filter(item => item.kind === "script-block").map(item => item.citation), [null, null]);
    h.index?.close();
  });

  it("includes graph flow authority in a complete scene read", async () => {
    const h = await harness();
    const production = h.bundle.productions.find((entry) => entry.meta.id === "saltlight")!;
    const sceneIndex = production.scenes.findIndex((entry) => entry.id === "sc_04");
    const scene = production.scenes[sceneIndex]!;
    if (!("shots" in scene)) throw new Error("fixture scene was already graph-backed");
    production.scenes[sceneIndex] = migrateLegacyScene(scene) as never;

    const { result, receipt } = await h.retrieval.call(h.mint().token, "get_scene", {
      productionId: "saltlight",
      sceneId: "sc_04",
      limit: 20,
    });
    const page = result as { items: Array<{ kind?: string; flow?: { nodes: unknown[]; edges: unknown[] } }> };
    const structure = page.items.find((item) => item.kind === "scene-flow");
    assert.ok(structure?.flow);
    assert.ok(structure.flow.nodes.length > 0);
    assert.ok(structure.flow.edges.length > 0);
    assert.equal(receipt.complete, true);
    h.index?.close();
  });

  it("returns durable export identity without exposing host paths or raw failures", async () => {
    const h = await harness({
      exports: (worldId) => [{
        id: "ex_finished",
        worldId,
        productionId: "saltlight",
        status: "failed",
        percent: 40,
        output: "C:\\Users\\author\\secret.mp4",
        error: "ffmpeg failed beside C:\\Users\\author\\secret.mp4",
      }],
    });
    const { result } = await h.retrieval.call(h.mint().token, "list_exports", { productionId: "saltlight" });
    const page = result as { items: Array<{ id: string; output: string | null; error: string | null }> };
    assert.deepEqual(page.items, [{
      id: "ex_finished",
      worldId: h.bundle.meta.worldId,
      productionId: "saltlight",
      status: "failed",
      percent: 40,
      output: null,
      error: "export failed",
    }]);
    h.index?.close();
  });

  it("keeps an export target stable while only its advisory progress changes", () => {
    const record: ArkeExportReadRecord = {
      id: "ex_running",
      worldId: "world-1",
      productionId: "saltlight",
      status: "running",
      percent: 10,
      output: null,
      error: null,
    };
    const before = exportsFence([record], record.worldId, record.productionId);
    const afterProgress = exportsFence([{ ...record, percent: 90 }], record.worldId, record.productionId);
    const afterTerminal = exportsFence([{ ...record, status: "done", percent: 100 }], record.worldId, record.productionId);

    assert.equal(afterProgress, before);
    assert.notEqual(afterTerminal, before);
  });

  it("keeps every track and clip addressable beyond the old 12-track and 40-clip prompt bounds", async () => {
    const h = await harness();
    const production = h.bundle.productions.find((entry) => entry.meta.id === "saltlight")!;
    const timeline: ProductionTimeline = {
      schemaVersion: 1,
      revision: 1,
      frameRate: 24,
      history: { undo: [], redo: [] },
      mix: { speechFirst: true, duckingDb: -9, lookAheadMs: 80, releaseMs: 400, limiterCeilingDb: -1 },
      library: [],
      tracks: Array.from({ length: 13 }, (_, trackIndex) => ({
        id: `tr_extra_${trackIndex}`,
        kind: "picture" as const,
        name: `Track ${trackIndex}`,
        order: trackIndex,
        muted: false,
        clips: Array.from({ length: 4 }, (_, clipIndex) => ({
          id: `cl_extra_${trackIndex}_${clipIndex}`,
          startFrame: clipIndex * 24,
          durationFrames: 24,
          sourceInFrames: 0,
          source: { kind: "shot" as const, shotId: "sh_001", sceneNumber: 1, shotNumber: 1, label: "Shot" },
        })),
      })),
    };
    production.timeline = { status: "ready", timeline };
    const token = h.mint().token;
    const items: Array<{ kind: string; clip?: { id: string } }> = [];
    let cursor: string | null | undefined;
    do {
      const { result } = await h.retrieval.call(token, "get_timeline", {
        productionId: "saltlight",
        limit: 20,
        ...(cursor ? { cursor } : {}),
      });
      const page = result as { items: typeof items; nextCursor: string | null };
      items.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor !== null);

    assert.equal(items.filter((item) => item.kind === "track").length, 13);
    assert.equal(items.filter((item) => item.kind === "clip").length, 52);
    assert.ok(items.some((item) => item.clip?.id === "cl_extra_12_3"));
    h.index?.close();
  });

  // The owner's film read as 3,500 rows: the library, every shot, every take with its whole prompt
  // and the shelf, after the few hundred that are the cut. Arke stopped at the first of 175 pages.
  it("reads the timeline's cut alone, fenced as the whole read (issue 3414)", async () => {
    let generation = {};
    const h = await harness({ withIndex: false, timelineReadGeneration: () => generation });
    const production = h.bundle.productions.find((entry) => entry.meta.id === "saltlight")!;
    const clip = (id: `cl_${string}`, startFrame: number, source: ProductionTimeline["tracks"][number]["clips"][number]["source"]) => ({ id, startFrame, durationFrames: 24, sourceInFrames: 0, source });
    production.timeline = { status: "ready", timeline: {
      schemaVersion: 1, revision: 4, frameRate: 24, history: { undo: [], redo: [] },
      mix: { speechFirst: true, duckingDb: -9, lookAheadMs: 80, releaseMs: 400, limiterCeilingDb: -1 },
      library: [{ kind: "shot", shotId: "sh_12" }, { kind: "shot", shotId: "sh_13" }],
      tracks: [{ id: "tr_story", kind: "picture", name: "Picture", order: 0, muted: false, clips: [
        clip("cl_shot", 0, { kind: "shot", shotId: "sh_12", sceneNumber: 4, shotNumber: 12, label: "Shot" }),
        clip("cl_take", 24, { kind: "take", takeId: production.takes[0]!.id, label: "Take" }),
      ] }],
    } };
    const read = async (section?: "cut") => {
      const token = h.mint().token, items: Array<{ kind: string }> = [];
      let cursor: string | null = null, revisionOrDigest = "";
      do {
        const { result } = await h.retrieval.call(token, "get_timeline", { productionId: "saltlight", limit: 20, ...(section ? { section } : {}), ...(cursor ? { cursor } : {}) });
        const part = result as { items: Array<{ kind: string }>; observedRevisionOrDigest: string; nextCursor: string | null };
        items.push(...part.items);
        ({ nextCursor: cursor, observedRevisionOrDigest: revisionOrDigest } = part);
      } while (cursor !== null);
      return { items, revisionOrDigest };
    };
    const whole = await read(), cut = await read("cut");
    const kinds = (items: Array<{ kind: string }>) => [...new Set(items.map((item) => item.kind))].sort();
    assert.ok(["library-item", "available-shot", "available-take", "available-artifact"].every((kind) => kinds(whole.items).includes(kind)), "the whole read lists what may be placed");
    assert.deepEqual(kinds(cut.items), kinds(whole.items).filter((kind) => !["library-item", "available-shot", "available-take", "available-artifact"].includes(kind)));
    assert.deepEqual(cut.items, whole.items.filter((item) => !["library-item", "available-shot", "available-take", "available-artifact"].includes(item.kind)), "what is on the timeline, unchanged and in order");
    assert.equal(cut.revisionOrDigest, whole.revisionOrDigest, "a card may cite either");
    assert.equal(cut.revisionOrDigest, timelineFence(production, h.bundle.artifacts));
    const token = h.mint().token;
    const first = await h.retrieval.call(token, "get_timeline", {productionId:"saltlight", section:"cut", limit:2});
    const cursor = (first.result as {nextCursor:string}).nextCursor;
    assert.ok(cursor);
    production.takes = production.takes.map((take, index) => index === 0 ? {...take, prompt:"A different take prompt."} : take);
    generation = {};
    await assert.rejects(h.retrieval.call(token, "get_timeline", {productionId:"saltlight", section:"cut", limit:2, cursor}), /changed/);
    const fresh = await read("cut");
    assert.notEqual(fresh.revisionOrDigest, cut.revisionOrDigest);
    assert.equal(fresh.revisionOrDigest, (await read()).revisionOrDigest);
    await assert.rejects(h.retrieval.call(h.mint().token, "get_timeline", { productionId: "saltlight", section: "everything" }), /section/);
    h.index?.close();
  });

  it("names the scene, cast and place of a clip cut from a story shot, outside the fence", async () => {
    const h = await harness({ withIndex: false });
    const production = h.bundle.productions.find((entry) => entry.meta.id === "saltlight")!;
    const clip = (id: `cl_${string}`, startFrame: number, source: ProductionTimeline["tracks"][number]["clips"][number]["source"]) => ({ id, startFrame, durationFrames: 24, sourceInFrames: 0, source });
    production.timeline = { status: "ready", timeline: {
      schemaVersion: 1, revision: 1, frameRate: 24, history: { undo: [], redo: [] },
      mix: { speechFirst: true, duckingDb: -9, lookAheadMs: 80, releaseMs: 400, limiterCeilingDb: -1 }, library: [],
      tracks: [{ id: "tr_story", kind: "picture", name: "Picture", order: 0, muted: false, clips: [
        clip("cl_shot", 0, { kind: "shot", shotId: "sh_21", sceneNumber: 6, shotNumber: 2, label: "Shot" }),
        clip("cl_gone", 24, { kind: "shot", shotId: "sh_gone", sceneNumber: 6, shotNumber: 9, label: "Deleted" }),
        clip("cl_artifact", 48, { kind: "artifact", artifactId: h.bundle.artifacts[0]!.id, label: "Artifact" }),
      ] }],
    } };
    type Item = { kind: string; clip?: { id: string }; story?: unknown; shot?: { id: string }; scene?: unknown; cast?: string[]; place?: string | null };
    const read = async () => {
      const token = h.mint().token, items: Item[] = [];
      let cursor: string | null = null, revisionOrDigest = "";
      do {
        const { result } = await h.retrieval.call(token, "get_timeline", { productionId: "saltlight", limit: 20, ...(cursor ? { cursor } : {}) });
        const part = result as { items: Item[]; observedRevisionOrDigest: string; nextCursor: string | null };
        items.push(...part.items);
        ({ nextCursor: cursor, observedRevisionOrDigest: revisionOrDigest } = part);
      } while (cursor !== null);
      return { items, revisionOrDigest };
    };
    const page = await read();
    const clips = page.items.filter((item) => item.kind === "clip");
    assert.deepEqual(clips.map((item) => item.clip!.id), ["cl_shot", "cl_gone", "cl_artifact"]);
    assert.deepEqual(clips[0]!.story, { scene: { id: "sc_06", number: 6, title: "Slack water" }, cast: ["bray-half-hitch", "maren-kest"], place: "the-vigil" });
    assert.equal("story" in clips[1]!, false, "a deleted shot is not guessed from its scene number");
    assert.equal("story" in clips[2]!, false);
    const shots = page.items.filter((item) => item.kind === "available-shot");
    assert.equal(shots.length, 13);
    const spoken = shots.find((item) => item.shot!.id === "sh_12")!;
    assert.deepEqual([spoken.cast, spoken.place], [["maren-kest"], "the-vigil"], "the place a description mentions is the place, not cast");

    // Scene, cast and place are read off the story as it stands; a sheet coming or going must not stale an edit to the cut.
    const fence = timelineFence(production, h.bundle.artifacts);
    assert.equal(page.revisionOrDigest, fence);
    h.bundle.sheets.splice(h.bundle.sheets.findIndex((sheet) => sheet.id === "maren-kest"), 1);
    const after = await read();
    assert.deepEqual((after.items.find((item) => item.clip?.id === "cl_shot")!.story as { cast: string[] }).cast, ["bray-half-hitch"]);
    assert.equal(after.items.length, page.items.length);
    assert.equal(after.revisionOrDigest, fence);
    assert.equal(timelineFence(production, h.bundle.artifacts), fence);
    h.index?.close();
  });

  it("names each shot of a board placed whole, with its place and the frames it plays (issue 3422)", async () => {
    const h = await harness({ withIndex: false });
    const production = h.bundle.productions.find((entry) => entry.meta.id === "saltlight")!;
    // A board of shots 22–24 filed as a pass and a segment per shot. Shot 24 looks out from the
    // rail to the Saltmarket: the board changes place inside itself, as chapter 2's gate and hall do.
    const clipTake = production.takes.find((take) => take.kind === "clip")!;
    const pass = { ...clipTake, id: "tk_board", coversShots: ["sh_22", "sh_23", "sh_24"] } as typeof clipTake;
    const segment = (shotId: string, inSec: number, outSec: number) =>
      ({ ...clipTake, id: `tk_${shotId}_cut`, coversShots: [shotId], segment: { passTakeId: "tk_board", inSec, outSec } }) as typeof clipTake;
    production.takes.push(pass, segment("sh_22", 0, 6), segment("sh_23", 6, 12), segment("sh_24", 12, 21));
    type Source = ProductionTimeline["tracks"][number]["clips"][number]["source"];
    const clip = (id: `cl_${string}`, startFrame: number, durationFrames: number, sourceInFrames: number, source: Source, more = {}) => ({ id, startFrame, durationFrames, sourceInFrames, source, ...more });
    production.timeline = { status: "ready", timeline: {
      schemaVersion: 1, revision: 1, frameRate: 24, history: { undo: [], redo: [] },
      mix: { speechFirst: true, duckingDb: -9, lookAheadMs: 80, releaseMs: 400, limiterCeilingDb: -1 }, library: [],
      tracks: [{ id: "tr_story", kind: "picture", name: "Picture", order: 0, muted: false, clips: [
        // Its first second trimmed away, and the board's end with it: the clip plays 1–16 s of the pass from frame 48.
        clip("cl_board", 48, 360, 24, { kind: "take", takeId: "tk_board", label: "Board" }),
        // The same board again from 13 s: only the harbour plays.
        clip("cl_harbour", 600, 48, 312, { kind: "take", takeId: "tk_board", label: "Board" }),
        clip("cl_back", 700, 48, 0, { kind: "take", takeId: "tk_board", label: "Board" }, { reverse: true }),
        clip("cl_cut", 800, 24, 0, { kind: "take", takeId: "tk_sh_23_cut", label: "Shot 23" }),
      ] }],
    } };
    const clips: Array<{ clip: { id: string }; story?: { scene: unknown; shots?: Array<Record<string, unknown>>; place?: string | null } }> = [];
    let cursor: string | null = null;
    do {
      const { result } = await h.retrieval.call(h.mint().token, "get_timeline", { productionId: "saltlight", section: "cut", limit: 20, ...(cursor ? { cursor } : {}) });
      const part = result as { items: Array<{ kind: string } & (typeof clips)[number]>; nextCursor: string | null };
      clips.push(...part.items.filter((item) => item.kind === "clip"));
      cursor = part.nextCursor;
    } while (cursor !== null);
    const story = (id: string) => clips.find((item) => item.clip.id === id)!.story!;
    const scene = { id: "sc_06", number: 6, title: "Slack water" };
    assert.deepEqual(story("cl_board").scene, scene);
    assert.deepEqual(story("cl_board").shots!.map((shot) => [shot.shotId, shot.number, shot.place, shot.startFrame, shot.endFrame]), [
      ["sh_22", 22, "the-vigil", 48, 168],
      ["sh_23", 23, "the-vigil", 168, 312],
      ["sh_24", 24, "the-saltmarket", 312, 408],
    ], "each shot where its segment plays, held to the clip's own frames");
    assert.deepEqual(story("cl_board").shots![0]!.cast, ["maren-kest"]);
    assert.deepEqual(story("cl_harbour").shots!.map((shot) => [shot.shotId, shot.startFrame, shot.endFrame]), [["sh_24", 600, 648]], "a shot the trim leaves out is not said");
    assert.deepEqual(story("cl_back").shots!.map((shot) => [shot.shotId, shot.startFrame, shot.endFrame]), [["sh_22", 700, 748]], "reversing the first two seconds still plays only the first shot");
    assert.deepEqual(story("cl_cut"), { scene, cast: ["the-chorister"], place: "the-vigil" }, "one shot's take reads as its shot");
    for (const [offset, expected] of [[0, ["sh_22"]], [6, ["sh_23"]], [12, ["sh_24"]], [11, ["sh_23","sh_24"]]] as const) {
      // Half a second of trim plus a source offset: the last case crosses the cut at 12 s.
      production.timeline.timeline.tracks[0]!.clips = [clip("cl_excerpt", 0, 24, 12, {
        kind:"take",takeId:pass.id,label:"Board excerpt",offsetSec:offset,
      })];
      const {result} = await h.retrieval.call(h.mint().token, "get_timeline", {productionId:"saltlight",section:"cut",limit:20});
      const rows = (result as ArkeTargetReadPage).items as Array<{kind:string;story?:{shots:Array<{shotId:string;partial?:boolean}>}}>;
      const visible = rows.find(row => row.kind === "clip")!.story!.shots;
      assert.deepEqual(visible.map(shot => shot.shotId), expected);
      assert.ok(visible.every(shot => shot.partial));
      const readiness = deriveProductionReadiness(h.bundle, production);
      const coverage = readiness.scenes.find(s => s.sceneId === "sc_06")!.checks.find(c => c.key === "in-cut")!;
      assert.deepEqual(pass.coversShots.filter(id => !coverage.missingIds.includes(id)), expected);
      assert.equal(coverage.completed, expected.length);
      assert.equal(readiness.checks.find(c => c.key === "cut")!.status, "missing");
    }
    h.index?.close();
  });

  it("reads the cut's checks with the timeline, outside the fence (design turn 288d)", async () => {
    const h = await harness({ withIndex: false });
    const production = h.bundle.productions.find((entry) => entry.meta.id === "saltlight")!;
    // A room tone laid twice from its top under one shot: the loop Gold on Gold was shown with.
    const room = (id: `cl_${string}`, startFrame: number) => ({ id, startFrame, durationFrames: 48, sourceInFrames: 0, role: "ambience" as const,
      source: { kind: "artifact" as const, artifactId: h.bundle.artifacts[0]!.id, label: "room.wav" } });
    production.timeline = { status: "ready", timeline: {
      schemaVersion: 1, revision: 1, frameRate: 24, history: { undo: [], redo: [] },
      mix: { speechFirst: true, duckingDb: -9, lookAheadMs: 80, releaseMs: 400, limiterCeilingDb: -1 }, library: [],
      tracks: [
        { id: "tr_story", kind: "picture", name: "Picture", order: 0, muted: false, clips: [
          { id: "cl_shot", startFrame: 0, durationFrames: 96, sourceInFrames: 0, source: { kind: "shot", shotId: "sh_21", sceneNumber: 6, shotNumber: 2, label: "Shot" } }] },
        { id: "tr_room", kind: "ambience", name: "Room", order: 1, muted: false, clips: [room("cl_room_a", 0), room("cl_room_b", 48)] },
      ],
    } };
    const { result } = await h.retrieval.call(h.mint().token, "get_timeline", { productionId: "saltlight", limit: 20 });
    const page = result as { items: Array<{ kind: string }>; observedRevisionOrDigest: string };
    assert.deepEqual(page.items.find((item) => item.kind === "cut-checks"), { kind: "cut-checks", passed: 0, of: 1, toFix: 1,
      items: [{ id: "room", name: "Room tone", result: "fix", says: "room.wav used 2 times", clipIds: ["cl_room_b"] }] });
    // Read off the scene and the look as they stand: a changed look must not stale an edit to the cut.
    const fence = timelineFence(production, h.bundle.artifacts);
    assert.equal(page.observedRevisionOrDigest, fence);
    production.meta.look = { sound: { roomTonePerPlace: false } };
    assert.equal(timelineFence(production, h.bundle.artifacts), fence);
    h.index?.close();
  });

  // Two takes made apart, back to back: nothing in either's record says the person and the place are the same on both sides.
  it("reads the cut's joins with its other checks, by the verdict filed, which does not move the edit's fence (issue 3451)", async () => {
    const h = await harness({ withIndex: false });
    const production = h.bundle.productions.find((entry) => entry.meta.id === "saltlight")!;
    const take = (id: `cl_${string}`, takeId: string, startFrame: number, label: string) => ({ id, startFrame, durationFrames: 72, sourceInFrames: 0,
      source: { kind: "take" as const, takeId: takeId as never, label } });
    const timeline: ProductionTimeline = {
      schemaVersion: 1, revision: 1, frameRate: 24, history: { undo: [], redo: [] },
      mix: { speechFirst: true, duckingDb: -9, lookAheadMs: 80, releaseMs: 400, limiterCeilingDb: -1 }, library: [],
      tracks: [{ id: "tr_story", kind: "picture", name: "Picture", order: 0, muted: false,
        clips: [take("cl_rail", "tk_01J8F0000000000000000000B2", 0, "Maren at the rail"), take("cl_lamps", "tk_01J8D0000000000000000000D4", 72, "The lamps answer")] }],
    };
    production.timeline = { status: "ready", timeline };
    const read = async () => {
      const page = (await h.retrieval.call(h.mint().token, "get_timeline", { productionId: "saltlight", limit: 20 })).result as
        { items: Array<{ kind: string; items?: Array<{ id: string }> }>; observedRevisionOrDigest: string };
      return { joins: page.items.find((item) => item.kind === "cut-checks")?.items?.find((item) => item.id === "joins"), fence: page.observedRevisionOrDigest };
    };
    const unseen = await read();
    assert.deepEqual(unseen.joins, { id: "joins", name: "Joins", result: "fix", says: "1 of 1 not looked at", clipIds: ["cl_lamps"] });
    const [join] = cutJoins(production, timeline), side = (value: { clipId: string; takeId: string; frameSec: number }) => ({ clipId: value.clipId, takeId: value.takeId, frameSec: value.frameSec });
    production.joinVerdicts = { [join!.key]: JoinVerdictRecordSchema.parse({ schemaVersion: 1, ts: "2026-12-06T00:00:00.000Z", key: join!.key,
      before: side(join!.before), after: side(join!.after), verdict: "holds", by: "test" }) };
    const seen = await read();
    assert.deepEqual(seen.joins, { id: "joins", name: "Joins", result: "pass", says: "1 holds" });
    // A verdict lies beside the cut: filing one must not make an edit prepared before it stale.
    assert.equal(seen.fence, unseen.fence);
    h.index?.close();
  });
});

describe("leased attachment reads", () => {
  async function withAttachment() {
    const h = await harness();
    const attachment = await h.attachments.ingestText(h.conversationId, "the verse under the harbour");
    h.known.set(attachment.id, attachment);
    return { ...h, attachment };
  }

  it("reads an attachment the run was given", async () => {
    const h = await withAttachment();
    const { result, receipt } = await h.retrieval.call(
      h.mint([h.attachment.id]).token,
      "get_attachment_text",
      { id: h.attachment.id },
    );
    assert.equal(receipt.tool, "get-attachment-text");
    assert.equal(receipt.status, "complete");
    assert.equal((result as { text: string }).text, "the verse under the harbour");
    h.index?.close();
  });

  it("refuses one the run was not given, without saying whether it exists", async () => {
    const h = await withAttachment();
    await assert.rejects(
      () => h.retrieval.call(h.mint().token, "get_attachment_text", { id: h.attachment.id }),
      (err: unknown) => err instanceof LeaseDeniedError && err.failure === "attachment-not-allowed",
    );
    h.index?.close();
  });

  it("stops a run reading an unbounded amount of text", async () => {
    const h = await harness();
    const big = await h.attachments.ingestText(h.conversationId, "x".repeat(200_000));
    h.known.set(big.id, big);
    const token = h.mint([big.id]).token;

    let total = 0;
    for (let i = 0; i < 10; i++) {
      try {
        const { result } = await h.retrieval.call(token, "get_attachment_text", {
          id: big.id,
          offset: total,
        });
        total += (result as { text: string }).text.length;
      } catch {
        break;
      }
    }
    assert.ok(total <= 32_000, `read ${total} characters, over the per-run bound`);
    h.index?.close();
  });

  /**
   * The budget caps how much a run reads, not where from — `offset` is free. So the passages a
   * run was served are the only honest account of what it may quote, and re-reading a prefix at
   * verification time can never reproduce one taken from deep in a long document.
   */
  it("remembers the passages a run was served, so a quotation can be checked against them", async () => {
    const h = await harness();
    const big = await h.attachments.ingestText(h.conversationId, `${"x".repeat(50_000)}THE-DEEP-PART`);
    h.known.set(big.id, big);
    const { result } = await h.retrieval.call(h.mint([big.id]).token, "get_attachment_text", {
      id: big.id,
      offset: 50_000,
    });
    const served = (result as { text: string }).text;
    assert.ok(served.includes("THE-DEEP-PART"));

    assert.deepEqual(h.retrieval.textReadBy(h.runId).get(big.id), [{ offset: 50_000, text: served }]);

    // And it does not outlive the run, or one run could quote what another read.
    h.retrieval.forgetRun(h.runId);
    assert.equal(h.retrieval.textReadBy(h.runId).size, 0);
    h.index?.close();
  });
});

async function rpc(url: string, method: string, params?: Record<string, unknown>) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return { status: res.status, body: res.status === 200 ? await res.json() : null };
}

describe("the served surface", () => {
  async function serve(withLease: boolean) {
    const h = await harness();
    const receipts: WorldChatCheckReceipt[] = [];
    const listed: Array<readonly string[]> = [];
    const server = new WorldQueryServer(
      () => null,
      withLease ? { retrieval: h.retrieval, onReceipt: (r) => receipts.push(r), onToolsListed: names => { listed.push(names); throw new Error("Broken diagnostic sink"); } } : undefined,
    );
    await server.start();
    return { h, server, receipts, listed };
  }

  it("offers the world-chat tools on a leased path and the ambient set on the plain one", async () => {
    const { h, server, listed } = await serve(true);
    const token = h.mint().token;

    const leased = await rpc(server.leasedUrl(token)!, "tools/list");
    const { tools } = (leased.body as { result: { tools: Array<{ name: string; description: string }> } }).result;
    const names = tools.map(t => t.name);
    assert.match(tools.find(t => t.name === "get_scene")!.description, /Check all pages.*existing coverage.*citation.*shot\.covers/);
    assert.deepEqual(listed, [names], "diagnostics report the catalogue actually served even if their sink throws");
    assert.ok(names.includes("search_sheets"));
    assert.ok(names.includes("get_attachment_text"));
    assert.ok(names.includes("get_production"), "the production read reaches leased callers (round 3)");
    assert.ok(names.includes("get_scene_script"), "complete target reads are leased");
    assert.ok(names.includes("get_scene_animatic"), "film review is a leased read");
    assert.ok(names.includes("get_timeline"), "the full timeline can be paged without entering prompts");
    assert.ok(!names.includes("get_place_plan"), "a world conversation has no production-bound Plan");

    const production = h.leases.mint({ worldId: h.bundle.meta.worldId, conversationId: h.conversationId, runId: h.runId, productionId: "saltlight" });
    server.attachLease(production.token, { retrieval: h.retrieval, productionId: production.productionId, onReceipt: () => {} });
    const productionList = await rpc(server.leasedUrl(production.token)!, "tools/list");
    const productionNames = (productionList.body as { result: { tools: Array<{ name: string }> } }).result.tools.map(tool => tool.name);
    assert.deepEqual(productionNames.filter(name => !names.includes(name)), ["get_place_plan"]);

    const ambient = await rpc(server.url()!, "tools/list");
    const ambientNames = (ambient.body as { result: { tools: Array<{ name: string }> } }).result.tools.map(
      (t) => t.name,
    );
    assert.ok(names.includes("describe_action"), "a collapsed action guide can be expanded (SPEC-050 R-5)");
    assert.ok(names.includes("read_skill"), "a craft skill the brief names can be read (design turn 286)");
    assert.ok(!ambientNames.includes("read_skill"), "the ambient surface is unchanged");
    assert.ok(!ambientNames.includes("get_attachment_text"), "attachment reads stay leased-only");
    assert.ok(!ambientNames.includes("describe_action"), "drafting agents prepare no world-chat actions");
    assert.ok(ambientNames.includes("get_production"), "drafting agents can read the production too");
    assert.equal(ambientNames.length, 6, "the ambient surface: the original five plus the production read");
    assert.equal(listed.length, 1, "ambient tools are not attributed to a writing lease");

    await server.stop();
    h.index?.close();
  });

  it("answers a leased call and hands back its receipt", async () => {
    const { h, server, receipts } = await serve(true);
    const token = h.mint().token;
    const res = await rpc(server.leasedUrl(token)!, "tools/call", {
      name: "search_canon",
      arguments: { query: "tide calling" },
    });
    assert.equal(res.status, 200);
    assert.equal(receipts.length, 1);
    assert.equal(receipts[0]!.tool, "search-canon");
    await server.stop();
    h.index?.close();
  });

  /**
   * World evidence needs an observedVersion and a contentHash, and checkReceiptIds needs a
   * check_... id. None of the three is part of the entity, so serialising only the result asked
   * the model to cite values it had never been shown — and an invented one fails verification and
   * takes the whole turn with it. The receipt always held them; now they travel back beside it.
   */
  it("hands the model the citation metadata its evidence has to carry", async () => {
    const { h, server } = await serve(true);
    const token = h.mint().token;
    const res = await rpc(server.leasedUrl(token)!, "tools/call", {
      name: "get_sheet",
      arguments: { id: "maren-kest" },
    });
    const content = (res.body as { result: { content: Array<{ text: string }> } }).result.content;

    const entity = JSON.parse(content[0]!.text) as { id: string };
    assert.equal(entity.id, "maren-kest", "the result stays first and unchanged");

    const cite = JSON.parse(content[1]!.text) as {
      checkReceiptId: string;
      citable: Array<{ ref: unknown; observedVersion: number; contentHash: string }>;
    };
    assert.match(cite.checkReceiptId, /^check_/, "so checkReceiptIds can name a real receipt");
    assert.equal(cite.citable.length, 1);
    assert.match(cite.citable[0]!.contentHash, /^sha256:/);
    assert.equal(typeof cite.citable[0]!.observedVersion, "number");

    await server.stop();
    h.index?.close();
  });

  it("rejects a malformed lease path instead of quietly serving the ambient world", async () => {
    const { h, server } = await serve(true);
    const res = await rpc(`${new URL(server.url()!).origin}/mcp/not-a-real-token`, "tools/list");
    assert.equal(res.status, 404, "falling back to ambient here would be the bypass the lease prevents");
    await server.stop();
    h.index?.close();
  });

  it("rejects a well-formed but unknown lease", async () => {
    const { h, server, receipts } = await serve(true);
    const res = await rpc(server.leasedUrl("a".repeat(64))!, "tools/call", {
      name: "search_canon",
      arguments: { query: "anything" },
    });
    const body = res.body as { result: { isError?: boolean } };
    assert.equal(body.result.isError, true);
    assert.deepEqual(receipts, [], "a denied lease observed nothing, so it records nothing");
    await server.stop();
    h.index?.close();
  });

  it("serves no leased path at all when no lease surface is configured", async () => {
    const { h, server } = await serve(false);
    const res = await rpc(server.leasedUrl("a".repeat(64))!, "tools/list");
    assert.equal(res.status, 404);
    await server.stop();
    h.index?.close();
  });
});

it("reads unfinished founding keys completely and fences retry state changes", async () => {
  const items: ArkeBuildItemRead[] = [{ key: "main-photo/maren-kest", kind: "main-photo", subject: "Maren", state: "failed", detail: "provider unavailable" },
    { key: "world-image", kind: "world-image", subject: "World", state: "unauthorized", detail: null }];
  const h = await harness({ buildItems: () => items });
  try {
    const token = h.mint().token;
    const first = await h.retrieval.call(token, "list_build_items", { limit: 1 });
    const page = first.result as { items: ArkeBuildItemRead[]; nextCursor: string };
    assert.equal(first.receipt.complete, false);
    const last = await h.retrieval.call(token, "list_build_items", { cursor: page.nextCursor, limit: 1 });
    assert.equal(last.receipt.complete, true);
    assert.deepEqual(last.receipt.target, { requirement: "founding-build", id: h.bundle.meta.worldId });
    assert.equal(last.receipt.observedRevisionOrDigest, buildItemsFence(items));
    assert.deepEqual([...page.items, ...(last.result as { items: ArkeBuildItemRead[] }).items], items);
    items[1] = { ...items[1]!, state: "running" };
    await assert.rejects(() => h.retrieval.call(token, "list_build_items", { cursor: page.nextCursor }), /changed while it was being read/);
  } finally { h.index?.close(); }
});
