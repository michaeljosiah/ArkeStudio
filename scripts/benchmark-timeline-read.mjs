// node --import tsx scripts/benchmark-timeline-read.mjs
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { ProductionBundleSchema, newId, TakeSchema } from "../packages/contracts/src/index.ts";
import { RENDER_PLAN_NO_TEXT_CASES } from "../packages/contracts/test/fixtures/render-plan-no-text-cases.ts";
import { WorldChatTargetReads } from "../packages/coordinator/src/world-chat/target-reads.ts";

const fixture = RENDER_PLAN_NO_TEXT_CASES.find(item => item.name === "plain cut, review-cut").args;
const lease = {worldId:"01J8F3K2QW9VZX4N7M0RTYB6HC", runId:"benchmark", token:"benchmark"};
const initial = ProductionBundleSchema.parse({...fixture.production, timeline:fixture.timeline});
const shotId = initial.scenes[0]?.shots[0]?.id ?? "sh_sample";
const prototype = TakeSchema.parse({id:newId("tk"), kind:"clip", coversShots:[shotId], provider:"test", model:"test", media:"clip.mp4",
  provenance:{canonRevision:1, sheets:{},sceneId:"sc_sample",sceneVersion:1}, cost:{estimatedMicroUsd:0,actualMicroUsd:0}, dispatchedAt:"2026-12-09T00:00:00Z"});
const median = values => +values.sort((a,b) => a-b)[Math.floor(values.length / 2)].toFixed(3);
for (const count of [0, 100, 1000, 3000]) {
  const production = {...initial, takes:[...initial.takes,...Array.from({length:count}, () => ({...prototype,id:newId("tk")}))]};
  const bundle = {meta:{worldId:lease.worldId}, productions:[production], sheets:[], artifacts:fixture.artifacts, props:[], referenceKits:[]};
  const reads = new WorldChatTargetReads({timelineReadGeneration:() => bundle});
  async function read(limit) {
    const items = [];
    let cursor;
    do {
      const page = await reads.call(lease, bundle, "get_timeline", {productionId:production.meta.id, section:"cut", limit, ...(cursor ? {cursor} : {})});
      items.push(...page.result.items);
      cursor = page.result.nextCursor;
    } while (cursor);
    return items;
  }
  const coldStart = performance.now();
  const expected = await read(20);
  const coldMs = performance.now() - coldStart;
  const output = {unplacedTakes:count, rows:expected.length, coldMs:+coldMs.toFixed(3)};
  for (const limit of [20, 3]) {
    const times=[];
    for (let i=0;i<18;i++) {
      const start=performance.now();
      const rows=await read(limit);
      if (i >= 3) times.push(performance.now()-start);
      assert.deepEqual(rows, expected);
    }
    output[limit === 20 ? "wholeCutMs" : "threeRowPagesMs"] = median(times);
  }
  console.log(JSON.stringify(output));
}
