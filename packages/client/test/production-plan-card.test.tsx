import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter } from "react-router";
import { deriveProductionReadiness, type ProductionPlanCard } from "@arke-studio/contracts";
import { ProductionPlanCardView } from "../src/components/production-plan-card.js";
import { __setStateForTest, __applyEventForTest, __setBridgeForTest } from "../src/lib/store.js";
import { FIXTURE_STATE } from "./fixture-state.js";

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(globalThis,{window:dom.window,document:dom.document,HTMLElement:dom.HTMLElement,Node:dom.Node,Event:dom.Event,IS_REACT_ACT_ENVIRONMENT:true});
let root: Root | null = null;
afterEach(async ()=>{ await act(async ()=>root?.unmount()); root=null; __setStateForTest(FIXTURE_STATE); dom.document.body.innerHTML=""; });

it("derives the live checklist despite a completed card snapshot and offers no approval control", async ()=>{
  const state = structuredClone(FIXTURE_STATE), world=state.world!, production=world.productions[0]!;
  const card: ProductionPlanCard = {kind:"production-plan",worldId:world.meta.worldId,productionId:production.meta.id,nextSteps:["Select the missing takes."],
    readiness:{...deriveProductionReadiness(world,production),ready:true},exports:[]};
  const container = dom.document.createElement("div") as unknown as HTMLElement; dom.document.body.append(container); root=createRoot(container);
  await act(async ()=>{ __setStateForTest(state); root!.render(<MemoryRouter><ProductionPlanCardView card={card}/></MemoryRouter>); });
  assert.ok([...container.querySelectorAll("button")].every(button => button.textContent === "Prepare this step"));
  const selection = ()=>[...container.querySelectorAll("li")].find(li=>li.textContent?.includes("Selected takes"))!;
  const before = selection().innerHTML;
  const changed = structuredClone(state); changed.world!.productions[0]!.selections={};
  await act(async ()=>__setStateForTest(changed));
  assert.ok(selection().querySelector('[aria-label="Incomplete"]'));
  assert.notEqual(selection().innerHTML,before,"Canonical state updates refresh the checklist");
  assert.match(container.textContent!,/Select the missing takes/);
  assert.equal(container.textContent!.includes("Approve"),false);
  await act(async ()=>root!.render(<MemoryRouter><ProductionPlanCardView card={{...card,worldId:"another-world"}}/></MemoryRouter>));
  assert.match(container.textContent!,/production is unavailable/);
  assert.equal(container.textContent!.includes("Selected takes"),false);
});

it("prepares only the named shot's image draft and retires the step when a frame is selected", async () => {
  const state = structuredClone(FIXTURE_STATE);
  const world = state.world!, production = world.productions[0]!;
  const card: ProductionPlanCard = { kind: "production-plan", worldId: world.meta.worldId, productionId: production.meta.id,
    nextSteps: [{ operation: "prepare-start-frame", sceneId: "sc_04", shotId: "sh_13" }], exports: [], readiness: null };
  const container = document.createElement("div");
  root = createRoot(container);
  const sent: Record<string, unknown>[] = [];
  __setBridgeForTest({ send: (frame: string) => sent.push(JSON.parse(frame)) } as unknown as NonNullable<Window["arke"]>);
  try {
    await act(async () => {
      __setStateForTest(state, { connection: "open" });
      root!.render(<MemoryRouter><ProductionPlanCardView card={card} /></MemoryRouter>);
    });
    assert.match(container.textContent!, /Scene 4 · Shot 13/);
    await act(async () => container.querySelector("button")!.click());
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0], { kind: "bench-open-subject", worldId: world.meta.worldId, productionId: production.meta.id,
      sceneId: "sc_04", subject: { kind: "shot", shotId: "sh_13" }, mode: "image", requireMissingStartFrame: true, requestId: sent[0]!.requestId });
    const settled = structuredClone(state);
    const changed = settled.world!.productions[0]!;
    const frame = changed.takes.find(take => take.kind === "frame")!;
    frame.coversShots = ["sh_13"];
    changed.selections.sh_13 = { startFrameTakeId: frame.id, acceptedTakeId: frame.id, trimInSec: 0 };
    await act(async () => __setStateForTest(settled));
    assert.match(container.textContent!, /This step is settled/);
    assert.equal([...container.querySelectorAll("li")].find(li => li.textContent?.includes("This step is settled"))?.querySelector("button"), null);
    assert.equal(sent.length, 1);
  } finally { __setBridgeForTest(null); }
});

it("does not re-derive a plan when unrelated export percentage state changes", async ()=>{
  const state=structuredClone(FIXTURE_STATE),world=state.world!,production=world.productions[0]!,takes=production.takes;
  let reads=0; Object.defineProperty(production,"takes",{enumerable:true,get(){reads++;return takes;}});
  const card: ProductionPlanCard={kind:"production-plan",worldId:world.meta.worldId,productionId:production.meta.id,nextSteps:[],readiness:null,exports:[]};
  const container=dom.document.createElement("div") as unknown as HTMLElement; dom.document.body.append(container); root=createRoot(container);
  await act(async()=>{__setStateForTest(state);root!.render(<MemoryRouter><ProductionPlanCardView card={card}/></MemoryRouter>);});
  const initialReads=reads; assert.ok(initialReads>0);
  for(let percent=1;percent<=3;percent++) await act(async()=>__applyEventForTest({type:"export.progress",at:"2026-10-04T00:00:00Z",worldId:world.meta.worldId,productionId:production.meta.id,exportId:"export",deliveryKind:"video",status:"running",percent,output:null,error:null}));
  assert.equal(reads,initialReads,"World and card export inputs retained their identity");
  await act(async()=>root!.render(<MemoryRouter><ProductionPlanCardView card={{...card,exports:[{id:"new",worldId:world.meta.worldId,productionId:production.meta.id,status:"running",deliveryKind:"video"}]}}/></MemoryRouter>));
  assert.ok(reads>initialReads,"A new export lifecycle record refreshes readiness");
});
