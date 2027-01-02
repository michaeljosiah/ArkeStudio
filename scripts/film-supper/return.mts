import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  topviewBudget, topviewLedgerCost, topviewReturnReview, ulid, type ClientMessage, type Job, type LedgerEntry,
} from "@arke-studio/contracts";
import { createNodeMediaHost } from "../../packages/coordinator/src/media/node-media-host.js";
import { inspectTakeScore } from "../../packages/coordinator/src/productions/take-request.js";
import { TopviewTakes } from "../../packages/coordinator/src/productions/topview.js";
import { JobQueue, type EnqueueInput } from "../../packages/coordinator/src/queue/dispatcher.js";
import { recordTakesFromJob } from "../../packages/coordinator/src/takes/arrival.js";
import { measureBoardCuts } from "../../packages/coordinator/src/takes/board-cuts.js";
import { atomicWriteFile } from "../../packages/coordinator/src/world/atomic.js";
import { containedWorldFilePath } from "../../packages/coordinator/src/world/contained-file.js";
import type { WorldStore } from "../../packages/coordinator/src/world/store.js";
import { sha256 } from "../../packages/coordinator/src/world/text-files.js";
import { until } from "../../packages/coordinator/test/wait.js";
import { supperPicture } from "./pictures.mjs";

/** Only called in the generated practice world. The fake account, wallet, submission
 * and media response have no connection to any configured service. */
export async function practiceReturn(store: WorldStore, clipId: string, media: { ffmpeg: string; ffprobe: string }, firstCut: number) {
  const production = () => store.getBundle().productions[0]!;
  const record = production().animaticApprovals![0]!;
  const { sceneId, productionId } = record;
  const base = { worldId: store.worldId, productionId };
  const scope = { ...base, sceneId, approvalId: record.requestId, clipIds: [clipId], resolution: 720 as const };
  const score = await inspectTakeScore(store, { ...scope, kind: "inspect-take-score", requestId: ulid() });
  assert.ok(score.ok, score.ok ? "" : score.reason);
  const { request, digest } = score;
  const shot = request.pieces[0]!.shotId;
  const wide = production().takes.find(item => item.provider === "user" && item.coversShots.includes(shot))!;
  const bytes = await readFile(join(store.dir, "productions", productionId, "takes", wide.id, wide.media!));
  assert.equal(sha256(bytes), wide.mediaHash);
  assert.equal(request.durationFrames, firstCut);
  assert.equal(request.dialogueCues![0]!.wholeReading, firstCut >= 108);
  const before = structuredClone(production().selections);
  const ledger: LedgerEntry[] = [], finished: Job[] = [];
  const key = async () => "practice:offline";
  let price = 1_500_000, sends = 0;
  const service = new TopviewTakes({ store: () => store, key,
    pricing: () => async () => ({ account: sha256("practice"), payableMicros: price, listMicros: price, balanceMicros: 5_000_000 }),
    enqueue: (input: EnqueueInput): Promise<Job> => queue.enqueue(input) });
  const queue = new JobQueue({
    journalPath: join(store.dir, "jobs.jsonl"), getKey: key,
    clients: { topview: {
      declarations: { supportsIdempotencyKey: false, holdUncertainSubmit: true, supportsLookupByKey: false, supportsListRecent: false, reportsCost: true },
      async submit(_, input) {
        const permit = input.topview!;
        assert.deepEqual(permit.decision.request, request);
        for (const item of [...request.inputImages, ...request.inputAudios]) assert.equal(sha256(permit.bytes.get(item.digest)!), item.digest);
        await permit.revalidate();
        sends++;
        return { remoteId: "practice", acceptedAt: store.now() };
      },
      async poll() { return { state: "succeeded", costCreditMicros: price }; },
      async fetchArtifacts() { return [{ name: "take.mp4", contentType: "video/mp4", data: bytes }]; },
      async cancel() { throw new Error("Unexpected practice cancellation"); },
    } },
    admit: async input => service.admits(input) ? { ok: true } : { ok: false, reason: "Missing practice decision" },
    prepareTopview: job => service.prepare(job), emit() {}, onProviderFault() {},
    ledger: { readJobIds: async () => new Set(ledger.map(row => row.jobId)),
      has: async id => ledger.some(row => row.jobId === id), append: async row => { ledger.push(row); } },
    landInWorld: async (_, action) => { await action(store.dir); return true; },
    onTerminal: job => { finished.push(job); }, pollIntervalMs: 10, baseIntervalMs: 1,
  });
  const rights = { reviewedRightsAndLikenesses: true, guideBasis: "licensed" } as const;
  const decision = async () => {
    const result = await service.run({ ...scope, ...rights, kind: "quote-topview", requestId: ulid(), digest });
    assert.ok(result.kind === "quote", JSON.stringify(result));
    const { quote } = result;
    assert.equal(quote.balanceMicros, 5_000_000);
    return { ...base, ...rights, kind: "approve-topview-take", requestId: ulid(), quoteId: quote.id, digest,
      payableMicros: quote.payableMicros, budgetMicros: topviewBudget(request, quote), microUsdPerCredit: 50_000,
      allowUploadAndSpend: true, acceptsUnreservedPrice: true } satisfies ClientMessage;
  };
  await queue.start();
  try {
    // The same reference filename now shows the closed box. It cannot
    // inherit the open box's quote, even if the rest of the scene matches.
    const prop = request.inputImages.flatMap(item => item.bindings).find(item => item.role === "prop")!;
    const path = await containedWorldFilePath(store.dir, prop.path);
    const original = await readFile(path);
    const first = await decision();
    try {
      await store.ownedWrite(() => atomicWriteFile(path, supperPicture(2, 148)));
      const stale = await service.run(first);
      assert.ok(stale.kind === "refused" && stale.reason.includes("references changed"));
    } finally {
      await store.ownedWrite(() => atomicWriteFile(path, original));
    }
    const old = await decision();
    price += 100_000;
    const changed = await service.run(old);
    assert.ok(changed.kind === "refused" && changed.reason.includes("price changed"));
    assert.equal(sends, 0);
    assert.equal(ledger.length, 0);
    const next = await decision();
    const attempts = await Promise.all([service.run(next), service.run(next)]);
    assert.deepEqual(attempts.map(item => item.kind), ["queued", "refused"]);
    await until(() => finished.length > 0, "offline practice job", 60_000);
    const job = finished[0]!;
    assert.equal(job.status, "succeeded", JSON.stringify(job.error));
    assert.equal(sends, 1);
    assert.deepEqual(ledger.map(row => [row.jobId, row.actualMicroUsd]), [[job.id, topviewLedgerCost(price, next.microUsdPerCredit)]]);
    const { mediaProbe, agentMediaTools } = createNodeMediaHost({ ...media, workerPath: "", slateFont: "" });
    const [take] = await recordTakesFromJob(store, job, ledger[0]!.actualMicroUsd, { mediaProbe, pictureTools: agentMediaTools,
      boardCuts: (path, signal) => measureBoardCuts(agentMediaTools, path, signal) }, ledger[0]!.actualSource);
    assert.ok(take && take.mediaHash === sha256(bytes) && take.id !== wide.id);
    assert.equal(take.cost.actualMicroUsd, ledger[0]!.actualMicroUsd);
    assert.deepEqual(production().selections, before);
    console.log("Offline double only. Changed box and price refused, one job and one simulated ledger entry after duplicate approval.");
    return take.id;
  } finally {
    await queue.dispose();
  }
}

export function checkPracticeReturn(store: WorldStore, id: string, firstCut: number) {
  const production = store.getBundle().productions[0]!;
  const take = production.takes.find(item => item.id === id)!;
  const review = topviewReturnReview(production, take, take.coversShots[0]!, store.getBundle().artifacts);
  assert.ok(review?.picture && review.mapping && review.retake);
  assert.deepEqual(review.issues, []);
  assert.deepEqual(review.cuts, []);
  assert.equal(review.sourceFrames, firstCut);
  assert.equal(review.info?.hasAudio, false);
  assert.deepEqual(review.picture.samples.filter(item => item.finding), []);
}
