// From packages/client: node --import tsx ../../scripts/benchmark-production-readiness.mjs
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { parseHTML } from "linkedom";
import { createElement, Profiler } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { deriveProductionReadiness, newId, ProductionBundleSchema, TakeSchema } from "../packages/contracts/src/index.ts";
import { ProductionPlanCardView } from "../packages/client/src/components/production-plan-card.tsx";
import { __setStateForTest } from "../packages/client/src/lib/store.ts";
import { FIXTURE_STATE } from "../packages/client/test/fixture-state.ts";

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(globalThis,{window:dom.window,document:dom.document,HTMLElement:dom.HTMLElement,Node:dom.Node,Event:dom.Event});
const root = createRoot(document.body.appendChild(document.createElement("div")));
const at = "2026-10-04T00:00:00Z";
const median = times => +times.sort((a,b) => a-b)[Math.floor(times.length / 2)].toFixed(3);
for (const count of [40, 200, 500]) {
  const takes = [], scenes = [], selections = {};
  for (let index=0; index<count; index++) {
    const shotId = `sh_${index}`;
    if (index % 10 === 0) {
      const number = index / 10 + 1;
      scenes.push({id:`sc_${number}`, slug:`scene-${number}`, number, title:`Crossing ${number}`, version:1, status:"draft", shots:[],
        script:{blocks:[{id:"blk_a",kind:"action",text:"They cross."}]}});
    }
    const scene = scenes.at(-1);
    scene.shots.push({id:shotId,number:index % 10+1,title:`Shot ${index}`,description:"A crossing."});
    for (let candidate=0;candidate<3;candidate++) {
      const take = TakeSchema.parse({id:newId("tk"),kind:"clip",coversShots:[shotId],provider:"fixture",model:"fixture",media:"clip.mp4",
        provenance:{canonRevision:1,sheets:{},sceneId:scene.id,sceneVersion:1},cost:{estimatedMicroUsd:0,actualMicroUsd:0},dispatchedAt:at});
      takes.push(take);
      if (!candidate) selections[shotId] = {trimInSec:0,acceptedTakeId:take.id};
    }
  }
  const film = ProductionBundleSchema.parse({meta:{id:"film",title:"Crossing",format:"video",status:"in-progress",created:at,updated:at,failureModes:[]},
    story:null,treatment:null,chapters:[],scenes,takes,reviews:[],selections});
  let world = {...FIXTURE_STATE.world, sheets:[],props:[],artifacts:[],referenceKits:[],productions:[film]};
  const card = {kind:"production-plan",worldId:world.meta.worldId,productionId:"film",exports:[],readiness:null,nextSteps:[]};
  const pure = [], relevant = [], unrelated = [], renderDurations = [];
  const onRender = (_id, _phase, actualDuration) => renderDurations.push(actualDuration);
  const update = () => flushSync(() => __setStateForTest({...FIXTURE_STATE,world}));
  update();
  flushSync(() => root.render(createElement(Profiler,{id:"plan",onRender},createElement(ProductionPlanCardView,{card}))));
  let unrelatedCommits = 0;
  for (let sample=0;sample<18;sample++) {
    let start = performance.now();
    deriveProductionReadiness(world, world.productions[0]);
    if (sample>=3) pure.push(performance.now()-start);
    const title = `Crossing ${sample}`;
    world = {...world,productions:[{...film,meta:{...film.meta,title}}]};
    start = performance.now();
    update();
    if (sample>=3) relevant.push(performance.now()-start);
    assert.equal(document.querySelector("h3").textContent,title);
    const renders = renderDurations.length;
    world = {...world,conversations:[...world.conversations]};
    start = performance.now();
    update();
    if (sample>=3) { unrelated.push(performance.now()-start); unrelatedCommits += renderDurations.length - renders; }
  }
  console.log(JSON.stringify({shots:count, pureMs:median(pure), changedCardMs:median(relevant), unrelatedMs:median(unrelated), unrelatedCommits}));
}
flushSync(() => root.unmount());
