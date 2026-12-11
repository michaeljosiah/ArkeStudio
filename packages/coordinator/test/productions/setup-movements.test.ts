import assert from "node:assert/strict";
import { it } from "node:test";
import {
  applyProductionSetupUpdate, nollywoodTarget, ProductionSetupDraftSchema, ProductionSetupUpdateSchema,
  productionSetupProblems, screenAdaptationSourceHash, type ProductionSetupDraft, type ScreenAdaptationDraft,
} from "@arke-studio/contracts";
import { adaptationDecision } from "../../src/productions/setup-adaptation.js";
import { scanWorld } from "../../src/world/scan.js";
import { FIXTURE_WORLD } from "../world/helpers.js";

it("keeps accepted film movements in order and refreshes only their generated prose on reaccept", async () => {
  const {bundle} = await scanWorld(FIXTURE_WORLD);
  const story = bundle.productions.find(p => p.meta.id === "the-ledger-of-nights")!;
  const chapter = story.chapters.find(c => !c.retired)!.id;
  const movement = (key: string, opens: string) => ({key, title:key, opens, closes:"The tide turns", chapters:[chapter], seconds:90});
  const first = movement("arrival","The boat comes in"), last = movement("departure","The rope falls");
  const checks = {agency:"yes",beloved:"yes",hooks:"varied",absences:"none",promises:"closed",limits:"held"};
  const season = (rows: typeof first[]): NonNullable<ScreenAdaptationDraft["season"]> => ({
    seasons:[{number:1,episodes:rows}], checks, escalations:[], freeAfter:null,
  });
  const draft = ProductionSetupDraftSchema.parse({
    schemaVersion:1, setupId:"cv_01J8F3K2QW9VZX4N7M0RTYB6HC", worldId:bundle.meta.worldId, revision:1, title:"A crossing",
    kind:"film", aspect:"16:9", frameRate:24, narrative:{}, arcs:[], references:[], openQuestions:[], scenes:[], episodes:[],
    source:{productionId:story.meta.id},filmTarget:nollywoodTarget("single"),adaptation:{
      steps:{target:"accepted",spine:"accepted",verdicts:"accepted",season:"current",episodes:"todo"},
      offered:"season",sourceHash:screenAdaptationSourceHash(story),season:season([first,last]),
    },
  });
  const accepted = adaptationDecision(draft,bundle,"season","accept");
  const changes = (d: ProductionSetupDraft) => productionSetupProblems(d,bundle.sheets,bundle.productions);
  const reaccept = (d: ProductionSetupDraft, rows: typeof first[]) => {
    const reopened = adaptationDecision(d,bundle,"season","reopen");
    const proposed = applyProductionSetupUpdate(reopened, {expectedRevision:reopened.revision,adaptation:{step:"season",season:season(rows)}});
    return adaptationDecision(proposed,bundle,"season","accept");
  };
  for (const scenes of [[], accepted.scenes.slice(1), [...accepted.scenes].reverse()]) {
    assert.match(changes({...accepted,scenes}).join(" "), /removing or reordering/);
  }
  assert.deepEqual(changes(accepted), []);
  const revised = movement("arrival","The boat misses the landing");
  const newPlan = reaccept(accepted,[revised,last]);
  assert.equal(newPlan.scenes[0]?.synopsis,revised.opens + "\n\n" + revised.closes);
  assert.deepEqual(changes(newPlan), [], "a regenerated synopsis does not require Scenes");
  const developed = applyProductionSetupUpdate(newPlan,{expectedRevision:newPlan.revision,
    scenes:[{key:"arrival",synopsis:"An authored opening with its own details."},{key:"lamp",title:"A light goes on",synopsis:"A window opens."}],
    sceneOrder:["arrival","lamp","departure"]});
  const kept = reaccept(developed,[revised,last]);
  assert.deepEqual(kept.scenes.map(s => s.key),["arrival","lamp","departure"]);
  assert.equal(kept.scenes[0]?.synopsis,"An authored opening with its own details.");
  assert.equal(kept.scenes[1]?.synopsis,"A window opens.");
  assert.match(changes(kept).join(" "),/final adaptation step/);
  assert.equal(ProductionSetupUpdateSchema.safeParse({expectedRevision:1,scenes:[{key:"arrival",movementSynopsis:true}]}).success,false);
});
