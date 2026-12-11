import assert from "node:assert/strict";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import {
  ProductionSetupDraftSchema, SceneCommandSchema, dramaSourceSnapshotPath, newId, nollywoodTarget, presetTarget,
  screenAdaptationSourceHash, ulid, type ProductionSetupDraft, type WorldBundle,
} from "@arke-studio/contracts";
import { createProductionFromPlan, openChapter, saveChapter } from "../../src/productions/ops.js";
import { applySceneCommand } from "../../src/productions/scene-commands.js";
import { planProductionSetup } from "../../src/productions/setup-plan.js";
import { WorldStateStaleError, WorldStore } from "../../src/world/store.js";
import { WorldChatAttachmentStore } from "../../src/world-chat/attachments.js";
import { QueryLeaseRegistry } from "../../src/world-chat/lease.js";
import { WorldChatRetrieval } from "../../src/world-chat/retrieval.js";
import { closeOnCleanup } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";

const STORY = "the-ledger-of-nights";
const NOW = "2026-09-08T09:00:00.000Z";
const writeOptions = () => ({ source: "test", requestId: ulid(), precondition: () => null });

function adaptationDraft(bundle: WorldBundle, kind: "microdrama" | "film", full: boolean): ProductionSetupDraft {
  const story = bundle.productions.find(p => p.meta.id === STORY)!;
  const part = { key: "arrival", title: "Arrival", opens: "The ledger arrives.", closes: "A stranger signs.", chapters: ["neap"], seconds: 90 };
  const scene = { key: "arrival", title: part.title, ...(kind === "film" ? { synopsis: part.opens + "\n\n" + part.closes } : {}) };
  return ProductionSetupDraftSchema.parse({
    schemaVersion: 1, setupId: newId("cv"), worldId: bundle.meta.worldId, revision: 1, title: "The returned ledger",
    kind, source: { productionId: STORY }, aspect: "16:9", frameRate: 24, narrative: {}, arcs: [], references: [], openQuestions: [],
    ...(kind === "film" ? { filmTarget: nollywoodTarget("single") } : { target: { ...presetTarget("global-app").target, episodes: 1, free: "all" } }),
    episodes: kind === "microdrama" ? [{ key: part.key, title: part.title, scenes: [scene.key] }] : [], scenes: [scene],
    adaptation: {
      steps: { target: "accepted", spine: "accepted", verdicts: "accepted", season: "accepted", episodes: full ? "accepted" : "current" },
      sourceHash: screenAdaptationSourceHash(story), targetReason: "A story of one return.",
      spine: { question: "Who owns the ledger?", wants: "The truth", needs: "A friend", inTheWay: "The tide", theme: "Trust",
        promise: "An answer", mustSurvive: [{ text: "The boat", chapter: "neap" }], limits: [] },
      units: [{ id: "ink", chapter: "neap", name: "Signing the ledger", anchor: "ink" }],
      verdicts: [{ id: "keep-ink", kind: "unit", name: "Signing", verdict: "keep", reason: "It opens the mystery.", chapters: ["neap"], units: ["ink"] }],
      season: { seasons: [{ number: 1, episodes: [part] }], freeAfter: null, escalations: [],
        checks: { agency: "Maren chooses.", beloved: "The boat stays.", hooks: "The signature.", absences: "None.", promises: "Answered.", limits: "One location." } },
      // A proposed final step can survive reopen. Only its acceptance authorizes a scene-level claim.
      episodes: { scenes: [{ key: scene.key, source: [{ chapter: "neap", unit: "ink" }] }] },
    },
  });
}

async function openStore() {
  const store = await WorldStore.open(await makeTempWorld(), { clock: () => NOW });
  closeOnCleanup(() => store.close());
  return store;
}

for (const kind of ["film", "microdrama"] as const) it(`creates ${kind} after Season with only author-approved source assignments`, async () => {
  const store = await openStore();
  const plan = planProductionSetup(store.getBundle(), adaptationDraft(store.getBundle(), kind, false), NOW);
  await createProductionFromPlan(store, plan, writeOptions());
  const project = store.getBundle().productions.find(p => p.meta.id === plan.production.id)!;
  assert.equal(project.adaptation!.plan.episodes, undefined);
  const chapter = await openChapter(store, STORY, "neap");
  const pins = [{ chapter: "neap", hash: chapter.bodyHash, version: chapter.version }];
  if (kind === "film") {
    assert.deepEqual(project.scenes[0]!.source, pins);
    assert.equal(project.season, null);
    assert.deepEqual(project.episodes, []);
  } else {
    assert.deepEqual(project.episodes[0]!.source, pins);
    assert.equal(project.scenes[0]!.source, undefined);
  }
});

it("lets a fully developed film cite additional scenes within its original movement", async () => {
  const store = await openStore();
  const draft = adaptationDraft(store.getBundle(), "film", true);
  draft.scenes.push({ key: "departure", title: "Departure" });
  draft.adaptation!.episodes!.scenes.push({ key: "departure", source: [{ chapter: "the-same-ink" }] });
  const plan = planProductionSetup(store.getBundle(), draft, NOW);
  assert.deepEqual(plan.initialContent!.scenes.map(s => s.record.source?.[0]?.chapter), ["neap", "the-same-ink"]);
  assert.deepEqual(plan.initialContent!.episodes, []);
});

it("raises the portable record reader when first writing an approved Invent with the author’s words", async () => {
  const store = await openStore();
  const outline = adaptationDraft(store.getBundle(), "film", false);
  outline.adaptation!.verdicts!.push({id:"umbrella",kind:"thread",name:"The umbrella",verdict:"invent",reason:"A visible sign.",
    chapters:[], authorQuote:{messageId:newId("msg"),quote:"Give the ferryman a red umbrella."}});
  const plan = planProductionSetup(store.getBundle(), outline, NOW);
  assert.ok(store.getBundle().meta.schemaVersion < 190);
  await createProductionFromPlan(store, plan, writeOptions());
  assert.equal(store.getBundle().meta.schemaVersion,190);
});

it("reopens the exact accepted plan, episode and scene pins, unique saved prose and the leased adaptation read", async () => {
  const store = await openStore();
  const outline = adaptationDraft(store.getBundle(), "microdrama", true);
  const chapter = await openChapter(store, STORY, "neap");
  const plan = planProductionSetup(store.getBundle(), outline, NOW);
  const withOtherWorldDecisions = { ...store.getBundle(), canon: { ...store.getBundle().canon, version: 97 } };
  assert.equal(planProductionSetup(withOtherWorldDecisions, outline, NOW).initialContent!.adaptation!.source.digestHash,
    plan.initialContent!.adaptation!.source.digestHash);
  await createProductionFromPlan(store, plan, writeOptions());
  await store.close();
  const reopened = await WorldStore.open(store.dir);
  closeOnCleanup(() => reopened.close());
  const bundle = reopened.getBundle(), id = plan.production.id;
  assert.equal(bundle.meta.schemaVersion, 189);
  const project = bundle.productions.find(p => p.meta.id === id)!;
  const expected = { chapter: "neap", hash: chapter.bodyHash, version: chapter.version };
  assert.deepEqual(project.episodes[0]!.source, [expected]);
  assert.deepEqual(project.scenes[0]!.source, [{ ...expected, unit: "ink" }]);
  assert.deepEqual(project.adaptation, plan.initialContent!.adaptation);
  const readJson = async (file: string) => JSON.parse(await readFile(join(reopened.dir, file), "utf8"));
  assert.deepEqual((await readJson(`productions/${id}/setup-origin.json`)).source, project.adaptation!.source);
  assert.deepEqual(await readJson(`.history/productions/${id}/adaptation/v1.json`), project.adaptation);
  assert.equal(await readFile(join(reopened.dir, dramaSourceSnapshotPath(id, chapter.bodyHash)), "utf8"), chapter.body);
  assert.equal((await readdir(join(reopened.dir, "productions", id, "source-snapshots"))).length, 1);
  const leases = new QueryLeaseRegistry(() => reopened.worldId);
  const lease = leases.mint({ worldId: reopened.worldId, conversationId: newId("cv"), runId: newId("run"), allowedAttachmentIds: [] });
  const reads = new WorldChatRetrieval({ leases, getBundle: () => bundle, getIndex: () => null,
    attachments: new WorldChatAttachmentStore(reopened.dir), findAttachment: async () => null });
  const result = await reads.call(lease.token, "get_production", { id, section: "adaptation" });
  assert.equal(result.receipt.status, "complete");
  assert.deepEqual(result.result, { id, adaptation: project.adaptation });

  // A new scene citation never silently acknowledges a changed chapter already cited.
  await saveChapter(reopened, STORY, chapter.file, chapter.body + "\nChanged after review.\n");
  const scene = project.scenes[0]!;
  const target = { productionId: id, sceneFile: project.sceneFiles[scene.id]!, sceneId: scene.id, baseVersion: scene.version };
  await assert.rejects(applySceneCommand(reopened, { ...target, command: { kind: "edit-scene", source: [{ chapter: "the-same-ink", unit: "ink" }] } }), /does not belong/);
  assert.equal(SceneCommandSchema.safeParse({ kind: "edit-scene", source: [{ chapter: "neap", hash: chapter.bodyHash }] }).success, false);
  const other = await openChapter(reopened, STORY, "the-same-ink");
  await applySceneCommand(reopened, { ...target, command: { kind: "edit-scene", source: [{ chapter: "neap", unit: "ink" }, { chapter: "the-same-ink" }] } });
  assert.deepEqual(reopened.getBundle().productions.find(p => p.meta.id === id)!.scenes[0]!.source, [
    { ...expected, unit: "ink" }, { chapter: "the-same-ink", hash: other.bodyHash, version: other.version },
  ]);
  assert.equal(await readFile(join(reopened.dir, dramaSourceSnapshotPath(id, other.bodyHash)), "utf8"), other.body);
});

it("refuses missing or stale source evidence before any part of the new production lands", async () => {
  const store = await openStore();
  const draft = adaptationDraft(store.getBundle(), "film", true);
  const plan = planProductionSetup(store.getBundle(), draft, NOW);
  const refs = draft.adaptation!.episodes!.scenes[0]!.source;
  refs[0] = { chapter: "missing" };
  assert.throws(() => planProductionSetup(store.getBundle(), draft, NOW), /no current saved prose/);
  const chapter = await openChapter(store, STORY, "neap");
  const file = join(store.dir, "productions", STORY, "chapters", chapter.file + ".md");
  await writeFile(file, (await readFile(file, "utf8")) + "\nAn edit outside the app.\n");
  await assert.rejects(createProductionFromPlan(store, plan, writeOptions()), (error: Error) =>
    error instanceof WorldStateStaleError && /chapter changed/i.test(error.message));
  await assert.rejects(readdir(join(store.dir, "productions", plan.production.id)), { code: "ENOENT" });
});
