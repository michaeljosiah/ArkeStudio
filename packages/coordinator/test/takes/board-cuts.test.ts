import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { currentPassSegments, segmentCutOf, segmentPlanEdges, type Job, type ProductionBundle, type Take } from "@arke-studio/contracts";
import { closeOnCleanup } from "../tmp.js";
import { recordTakesFromJob } from "../../src/takes/arrival.js";
import { boardSegmentBounds, matchBoundaries, onStreamClock, type BoardCuts } from "../../src/takes/board-cuts.js";
import { judgeCuts } from "../../src/takes/checks.js";
import { acceptPass, acceptTake, passSegments, recutPass } from "../../src/takes/review.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";

/*
 * A board's segments cut where its picture cuts (issue 3410). Chapter 2's boards came back from
 * Wan 3.0 with their cuts up to 1.3 s from the plan (B1: 4 → 5.13, 9 → 9.97, 13 → 14.20), later
 * across a board, and with cuts of their own inside shots; cut at the plan's seconds, 46 segments
 * held a cut inside.
 */

const CLOCK = () => "2026-12-01T12:00:00.000Z";
const WORLD = "01J8F3K2QW9VZX4N7M0RTYB6HC";

async function open() {
  const dir = await makeTempWorld();
  const store = await WorldStore.open(dir, { clock: CLOCK });
  closeOnCleanup(() => store.close());
  return { dir, store };
}

/** A board of three of Saltlight's shots, planned to cut at 6 and 12 s of 19.5. */
function boardJob(landed: string, id = "jb_01J8E0000000000000000000P1"): Job {
  return {
    id,
    idempotencyKey: `01J8E1000000000000000000${id.slice(-2)}`,
    worldId: WORLD,
    productionId: "saltlight",
    target: { kind: "scene-pass", id: "sc_04", coversShots: ["sh_12", "sh_13", "sh_14"] },
    capability: "video",
    provider: "higgsfield",
    model: "wan-3.0",
    params: {
      prompt: "the board prompt",
      shotPlan: [
        { shotId: "sh_12", number: 12, startSec: 0, endSec: 6 },
        { shotId: "sh_13", number: 13, startSec: 6, endSec: 12 },
        { shotId: "sh_14", number: 14, startSec: 12, endSec: 19.5 },
      ],
      provenance: { canonRevision: 42, sheets: { "maren-kest": 4 } },
    },
    estimatedMicroUsd: 300000,
    status: "succeeded",
    providerJobId: "hf_p1",
    attempt: 1,
    landing: { dir: `productions/saltlight/incoming/${id}` },
    landedFiles: [landed],
    error: null,
    createdAt: "2026-12-01T11:00:00Z",
    updatedAt: "2026-12-01T11:05:00Z",
  };
}

async function land(dir: string, id = "jb_01J8E0000000000000000000P1"): Promise<string> {
  const rel = `productions/saltlight/incoming/${id}/clip.mp4`;
  await mkdir(join(dir, `productions/saltlight/incoming/${id}`), { recursive: true });
  await writeFile(join(dir, rel), Buffer.from(`board bytes ${id}`));
  return rel;
}

const production = (store: WorldStore): ProductionBundle => store.getBundle().productions.find((candidate) => candidate.meta.id === "saltlight")!;
const edges = (take: Take) => [take.coversShots[0], take.segment!.inSec, take.segment!.outSec, segmentCutOf(take)?.in ?? null, segmentCutOf(take)?.out ?? null];

it("files only the pass and preserves other files in its landing directory (#3827)", async () => {
  const { dir, store } = await open();
  const job = boardJob(await land(dir));
  const other = join(dir, job.landing!.dir, "other.mp4");
  await writeFile(other, "a second output");
  const [pass] = await recordTakesFromJob(store, job, 0);
  assert.ok(pass?.media);
  assert.equal(await readFile(other, "utf8"), "a second output");
  assert.equal(await readFile(join(dir, "productions/saltlight/takes", pass.id, pass.media), "utf8"), "board bytes " + job.id);
});

it("leaves a shared directory intact when the job has no dedicated landing directory", async () => {
  const { dir, store } = await open();
  const job = boardJob(await land(dir));
  const folder = join(dir, job.landing!.dir);
  delete job.landing;
  const [pass] = await recordTakesFromJob(store, job, 0);
  assert.ok(pass?.media);
  await writeFile(join(folder, "next.mp4"), "next pass");
});

describe("a board's boundaries take the cuts that are plainly theirs (issue 3410)", () => {
  it("follows cuts that land late, as B1's did, to their own seconds", () => {
    assert.deepEqual(matchBoundaries([4, 9, 13], [5.13, 9.97, 14.2]), [5.13, 9.97, 14.2]);
  });

  it("keeps the plan's second for a boundary with no cut in reach", () => {
    assert.deepEqual(matchBoundaries([4, 9, 13], [5.13, 14.2]), [5.13, null, 14.2], "a model that did not cut at 9");
    assert.deepEqual(matchBoundaries([4, 9, 13], [5.13, 10.6, 14.2]), [5.13, null, 14.2], "or cut 1.6 s late, past the reach");
  });

  it("moves no boundary for a cut the model made inside a shot", () => {
    assert.deepEqual(matchBoundaries([4, 9, 13], [5.13, 7, 9.97, 14.2]), [5.13, 9.97, 14.2], "7 s is out of every boundary's reach");
    // Two cuts in a boundary's reach: which is the shot's own cannot be told from the times.
    assert.deepEqual(matchBoundaries([4, 9, 13], [5.13, 8.2, 9.97, 14.2]), [5.13, null, 14.2]);
  });

  it("pairs a short shot's two late cuts with its two boundaries, and keeps both on the plan when one cut could be either", () => {
    assert.deepEqual(matchBoundaries([4, 6], [5.1, 7]), [5.1, 7], "the only pairing of both");
    assert.deepEqual(matchBoundaries([4, 6], [5]), [null, null], "a second late, or a second early");
  });

  it("cuts each segment at its boundaries and records which edges sit on a cut and which on the plan", () => {
    const plan = [{ shotId: "a", inSec: 0, outSec: 4 }, { shotId: "b", inSec: 4, outSec: 9 }, { shotId: "c", inSec: 9, outSec: 13 }, { shotId: "d", inSec: 13, outSec: 15 }];
    const bounds = boardSegmentBounds(plan, { durationSec: 15, cuts: [5.13, 14.2] });
    assert.deepEqual(bounds.map((bound) => [bound.shotId, bound.inSec, bound.outSec, bound.cut.in ?? null, bound.cut.out ?? null]), [
      ["a", 0, 5.13, null, "cut"],
      ["b", 5.13, 9, "cut", "plan"],
      ["c", 9, 14.2, "plan", "cut"],
      ["d", 14.2, 15, "cut", null],
    ]);
    assert.deepEqual(bounds[1]!.cut.planned, { inSec: 4, outSec: 9 }, "the plan is kept for a later cut of the board");
    assert.deepEqual(boardSegmentBounds(plan, null).map((bound) => [bound.inSec, bound.outSec, bound.cut.in ?? null, bound.cut.out ?? null]),
      [[0, 4, null, "plan"], [4, 9, "plan", "plan"], [9, 13, "plan", "plan"], [13, 15, "plan", null]], "no cuts read: every edge on the plan, and said");
  });

  it("puts a cut back on the plan rather than leave a segment shorter than a flash, or backwards, beside an edge kept on it", () => {
    // 9 s has three cuts in reach and so keeps the plan; 10 s has only 8.9, which would end the shot before it starts.
    const plan = [{ shotId: "a", inSec: 0, outSec: 9 }, { shotId: "b", inSec: 9, outSec: 10 }, { shotId: "c", inSec: 10, outSec: 14 }];
    assert.deepEqual(matchBoundaries([9, 10], [7.8, 8.4, 8.9]), [null, 8.9]);
    assert.deepEqual(boardSegmentBounds(plan, { durationSec: 14, cuts: [7.8, 8.4, 8.9] }).map((bound) => [bound.inSec, bound.outSec]), [[0, 9], [9, 10], [10, 14]]);
  });

  it("puts a frame's time on its stream's own ticks", () => {
    assert.equal(onStreamClock(5.16670000123, "1/12288"), 63488 / 12288);
    assert.equal(onStreamClock(5.1666666, "1/24"), 124 / 24);
    assert.equal(onStreamClock(5.1666666, undefined), 5.166667);
  });

  it("says an edge kept on the plan in the take's checks, before anything found inside", () => {
    assert.deepEqual(judgeCuts([], 5, [], { start: true, end: false }), { id: "cuts-inside", result: "fix", says: "start from the plan" });
    assert.deepEqual(judgeCuts([1.1], 5, [], { start: false, end: true }), { id: "cuts-inside", result: "fix", says: "end from the plan · at 1.1 s" });
    assert.deepEqual(judgeCuts([], 5, [], { start: true, end: true }), { id: "cuts-inside", result: "fix", says: "both ends from the plan" });
    assert.deepEqual(judgeCuts([], 5), { id: "cuts-inside", result: "pass", says: "none" }, "a segment on its cuts with none inside passes");
  });
});

describe("a board landing (issue 3410)", () => {
  it("cuts its segments where its picture cuts when those drift from the plan", async () => {
    const { dir, store } = await open();
    const asked: string[] = [];
    const boardCuts = async (path: string): Promise<BoardCuts> => { asked.push(path); return { durationSec: 19.5, cuts: [6.9, 12.8] }; };
    const [pass, ...segments] = await recordTakesFromJob(store, boardJob(await land(dir)), 300000, { boardCuts });
    assert.equal(asked.length, 1, "read once, before the gate, from the landed clip");
    assert.match(asked[0]!, /incoming/);
    assert.deepEqual(segments.map(edges), [
      ["sh_12", 0, 6.9, null, "cut"],
      ["sh_13", 6.9, 12.8, "cut", "cut"],
      ["sh_14", 12.8, 19.5, "cut", null],
    ]);
    for (const segment of segments) assert.equal(segment.segment!.passTakeId, pass!.id);
    assert.deepEqual(segments.map((segment) => segment.cost.actualMicroUsd), [92307, 92307, 115386], "shares stay the plan's, which is what was bought");
    assert.equal(store.getBundle().meta.schemaVersion, 54, "no schema raise: the record rides in the take's params");
    // The record survives the scan, exactly as written.
    const scanned = production(store).takes.find((take) => take.id === segments[1]!.id)!;
    assert.deepEqual(segmentCutOf(scanned), { planned: { inSec: 6, outSec: 12 }, in: "cut", out: "cut" });
  });

  it("keeps the plan's second where a boundary has no single cut, and its segments' checks say so", async () => {
    const { dir, store } = await open();
    const takes = await recordTakesFromJob(store, boardJob(await land(dir)), null, { boardCuts: async () => ({ durationSec: 19.5, cuts: [6.9, 10.2, 13.4] }) });
    // 10.2 s is 1.8 s from 12, out of its reach: a cut inside shot 13. 13.4 is 12's own.
    assert.deepEqual(takes.slice(1).map(edges), [["sh_12", 0, 6.9, null, "cut"], ["sh_13", 6.9, 13.4, "cut", "cut"], ["sh_14", 13.4, 19.5, "cut", null]]);
    const { dir: other, store: second } = await open();
    const unmatched = await recordTakesFromJob(second, boardJob(await land(other)), null, { boardCuts: async () => ({ durationSec: 19.5, cuts: [6.9, 11.2, 12.9] }) });
    assert.deepEqual(unmatched.slice(1).map(edges), [["sh_12", 0, 6.9, null, "cut"], ["sh_13", 6.9, 12, "cut", "plan"], ["sh_14", 12, 19.5, "plan", null]],
      "two cuts in reach of 12 s: it stays where the plan put it");
    const bundle = production(second);
    assert.deepEqual(segmentPlanEdges(bundle.takes, bundle.takes.find((take) => take.id === unmatched[2]!.id)!), { start: false, end: true });
    assert.deepEqual(segmentPlanEdges(bundle.takes, bundle.takes.find((take) => take.id === unmatched[3]!.id)!), { start: true, end: false });
  });

  it("ignores a cut the model added inside a shot", async () => {
    const { dir, store } = await open();
    const takes = await recordTakesFromJob(store, boardJob(await land(dir)), null, { boardCuts: async () => ({ durationSec: 19.5, cuts: [3.1, 6.9, 12.8, 16.4] }) });
    assert.deepEqual(takes.slice(1).map((take) => [take.segment!.inSec, take.segment!.outSec]), [[0, 6.9], [6.9, 12.8], [12.8, 19.5]]);
  });

  it("replayed after a stop part-way, cuts the segments it still owes to meet those it kept, or none at all (codex on PR 3438)", async () => {
    const { dir, store } = await open();
    // Planned to cut at 6 and 7 s; the picture cut at 7.2 and 8.1.
    const planned = boardJob(await land(dir));
    const job = { ...planned, params: { ...planned.params, generationQuoteProduction: true, shotPlan: [
      { shotId: "sh_12", number: 12, startSec: 0, endSec: 6 }, { shotId: "sh_13", number: 13, startSec: 6, endSec: 7 },
      { shotId: "sh_14", number: 14, startSec: 7, endSec: 19.5 }] } };
    const first = await recordTakesFromJob(store, job, null, { boardCuts: async () => ({ durationSec: 19.5, cuts: [7.2, 8.1] }) });
    assert.deepEqual(first.slice(1).map((take) => [take.segment!.inSec, take.segment!.outSec]), [[0, 7.2], [7.2, 8.1], [8.1, 19.5]]);
    // It stopped after filing shot 12's segment.
    for (const owed of first.slice(2)) await store.ownedWrite(() => rm(join(dir, "productions/saltlight/takes", owed.id), { recursive: true, force: true }));
    await assert.rejects(recordTakesFromJob(store, job, null, { boardCuts: async () => null }), /cannot be cut to meet those already filed/,
      "the plan's 7 s would run shot 13 backwards from the 7.2 s shot 12 kept");
    for (const owed of first.slice(2)) {
      await assert.rejects(readFile(join(dir, "productions/saltlight/takes", owed.id, "take.json")), "nothing owed is filed backwards");
    }
    const again = await recordTakesFromJob(store, job, null, { boardCuts: async () => ({ durationSec: 19.5, cuts: [7.2, 8.1] }) });
    assert.deepEqual(again.slice(1).map(edges), [["sh_12", 0, 7.2, null, "cut"], ["sh_13", 7.2, 8.1, "cut", "cut"], ["sh_14", 8.1, 19.5, "cut", null]]);
  });

  it("replayed, a quoted board keeps the segments it already wrote and reads nothing again", async () => {
    const { dir, store } = await open();
    const job = { ...boardJob(await land(dir)), params: { ...boardJob("").params, generationQuoteProduction: true } };
    let asked = 0;
    const first = await recordTakesFromJob(store, job, null, { boardCuts: async () => { asked++; return { durationSec: 19.5, cuts: [6.9, 12.8] }; } });
    const again = await recordTakesFromJob(store, job, null, { boardCuts: async () => { asked++; return { durationSec: 19.5, cuts: [7.2, 13.1] }; } });
    assert.equal(asked, 1);
    assert.deepEqual(again.map((take) => take.id), first.map((take) => take.id));
    assert.deepEqual(again.slice(1).map(edges), first.slice(1).map(edges), "where it was cut the first time");
  });

  it("is cut at the plan, and says so, where the picture cannot be read", async () => {
    const { dir, store } = await open();
    const takes = await recordTakesFromJob(store, boardJob(await land(dir)), null, { boardCuts: async () => { throw new Error("decoder refused"); } });
    assert.deepEqual(takes.slice(1).map(edges), [["sh_12", 0, 6, null, "plan"], ["sh_13", 6, 12, "plan", "plan"], ["sh_14", 12, 19.5, "plan", null]]);
  });
});

describe("a landed board cut again (issue 3410)", () => {
  it("files new segments where its picture cuts, keeps the old, and moves no choice", async () => {
    const { dir, store } = await open();
    const [pass, first, second, third] = await recordTakesFromJob(store, boardJob(await land(dir)), 300000);
    await acceptTake(store, production(store), { takeId: first!.id, shotId: "sh_12", by: "user" });
    const before = production(store).selections;

    const recut = await recutPass(store, production(store), { takeId: pass!.id, measured: { durationSec: 19.5, cuts: [6.9, 12.8] } });
    assert.equal(recut.takes.length, 3, "every segment moved");
    assert.deepEqual([recut.onCuts, recut.boundaries], [2, 2]);
    const now = production(store);
    for (const old of [first, second, third]) assert.ok(now.takes.some((take) => take.id === old!.id), "the old segments are kept");
    assert.deepEqual(recut.takes.map(edges), [["sh_12", 0, 6.9, null, "cut"], ["sh_13", 6.9, 12.8, "cut", "cut"], ["sh_14", 12.8, 19.5, "cut", null]]);
    assert.deepEqual(recut.takes.map((take) => segmentCutOf(take)?.replaces), [first!.id, second!.id, third!.id]);
    assert.deepEqual(recut.takes.map((take) => take.cost), [first!.cost, second!.cost, third!.cost], "the same share of the same charge");
    assert.deepEqual(now.selections, before, "no choice moved");
    assert.equal(now.selections["sh_12"]?.acceptedTakeId, first!.id);
    assert.deepEqual(passSegments(now, pass!.id).map((member) => member.takeId), recut.takes.map((take) => take.id), "the board is its new segments now");
    assert.deepEqual([...currentPassSegments(now.takes, pass!.id).values()].flat().map((take) => take.id).sort(), recut.takes.map((take) => take.id).sort());

    // Cut again the same way, nothing moves.
    const again = await recutPass(store, now, { takeId: pass!.id, measured: { durationSec: 19.5, cuts: [6.9, 12.8] } });
    assert.equal(again.takes.length, 0);
    assert.equal(production(store).takes.length, now.takes.length);

    // A person's accept moves the choices onto the new segments.
    const accepted = await acceptPass(store, production(store), { takeId: pass!.id, by: "user" });
    assert.equal(accepted.recut, null);
    assert.equal(production(store).selections["sh_12"]?.acceptedTakeId, recut.takes[0]!.id);
    assert.equal(production(store).selections["sh_14"]?.acceptedTakeId, recut.takes[2]!.id);
  });

  it("files a new segment for a cut found on the plan's own second, though nothing moves (codex on PR 3438)", async () => {
    const { dir, store } = await open();
    // Cut where no picture could be read: every edge on the plan, and the checks say so.
    const [pass, ...planned] = await recordTakesFromJob(store, boardJob(await land(dir)), null);
    // The model cut exactly where it was asked.
    const recut = await recutPass(store, production(store), { takeId: pass!.id, measured: { durationSec: 19.5, cuts: [6, 12] } });
    assert.deepEqual(recut.takes.map(edges), [["sh_12", 0, 6, null, "cut"], ["sh_13", 6, 12, "cut", "cut"], ["sh_14", 12, 19.5, "cut", null]]);
    assert.deepEqual(recut.takes.map((take) => segmentCutOf(take)?.replaces), planned.map((take) => take.id));
    const now = production(store);
    for (const take of recut.takes) assert.deepEqual(segmentPlanEdges(now.takes, take), { start: false, end: false }, "no edge on the plan now");
    // Cut again the same way, there is nothing left to say.
    const again = await recutPass(store, now, { takeId: pass!.id, measured: { durationSec: 19.5, cuts: [6, 12] } });
    assert.equal(again.takes.length, 0, "already cut where its picture cuts");
  });

  it("matches against the plan each segment keeps, and leaves a segment that would not move as it is", async () => {
    const { dir, store } = await open();
    const [pass, first, second, third] = await recordTakesFromJob(store, boardJob(await land(dir)), null, { boardCuts: async () => ({ durationSec: 19.5, cuts: [6.9] }) });
    assert.deepEqual([first, second, third].map((take) => [take!.segment!.inSec, take!.segment!.outSec]), [[0, 6.9], [6.9, 12], [12, 19.5]]);
    // Read again, the cut at 12 is found: 12.8 is matched against the plan's 12, not anything earlier.
    const recut = await recutPass(store, production(store), { takeId: pass!.id, measured: { durationSec: 19.5, cuts: [6.9, 12.8] } });
    assert.deepEqual(recut.shots.map((shot) => shot.now === shot.before), [true, false, false], "shot 12 did not move and keeps its segment");
    assert.deepEqual(recut.takes.map(edges), [["sh_13", 6.9, 12.8, "cut", "cut"], ["sh_14", 12.8, 19.5, "cut", null]]);
    assert.deepEqual(passSegments(production(store), pass!.id).map((member) => member.takeId), [first!.id, recut.takes[0]!.id, recut.takes[1]!.id]);
  });

  it("accepted on Arke's card, cuts the board first and selects the new segments in the same change", async () => {
    const { dir, store } = await open();
    const [pass, first] = await recordTakesFromJob(store, boardJob(await land(dir)), null);
    await acceptTake(store, production(store), { takeId: first!.id, shotId: "sh_12", by: "user" });
    const reviews = join(dir, "productions/saltlight/reviews.jsonl");
    const reviewLines = (await readFile(reviews, "utf8")).trim().split("\n").length;
    const { decisions, recut } = await acceptPass(store, production(store), { takeId: pass!.id, by: "world-chat:cv_1", measured: { durationSec: 19.5, cuts: [6.9, 12.8] } });
    assert.ok(recut && recut.takes.length === 3);
    assert.deepEqual(decisions.slice(1).map((decision) => decision.takeId), recut.takes.map((take) => take.id), "each shot accepts its new segment");
    const now = production(store);
    assert.deepEqual(["sh_12", "sh_13", "sh_14"].map((shotId) => now.selections[shotId]?.acceptedTakeId), recut.takes.map((take) => take.id));
    assert.equal((await readFile(reviews, "utf8")).trim().split("\n").length, reviewLines + 4, "the board's decision and its three shots'");
    assert.ok(now.takes.some((take) => take.id === first!.id), "the segment it replaced is kept");
  });

  it("refuses what is not a board", async () => {
    const { dir, store } = await open();
    const [, first] = await recordTakesFromJob(store, boardJob(await land(dir)), null);
    await assert.rejects(recutPass(store, production(store), { takeId: first!.id, measured: { durationSec: 19.5, cuts: [] } }), /not a board's clip/);
  });
});
