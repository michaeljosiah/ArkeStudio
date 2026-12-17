import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ProductionSetupDraftSchema, ProductionSetupUpdateSchema, ScreenAdaptationDraftSchema,
  applyProductionSetupUpdate, decideAdaptation, newScreenAdaptation, productionSetupProblems, proposeAdaptation,
  screenAdaptationSourceHash, nollywoodTarget, type ScreenAdaptationDraft,
} from "../src/index.js";

const baseline = () => ProductionSetupDraftSchema.parse({
  worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC", setupId:"cv_01J8F3K2QW9VZX4N7M0RTYB6HC",
  schemaVersion:1, revision:1, title:"A crossing", kind:"microdrama", aspect:"9:16", frameRate:24,
  source:{productionId:"source"}, narrative:{}, arcs:[], references:[], openQuestions:[], episodes:[], scenes:[],
});
const unit = {id:"bell",chapter:"crossing",name:"The bell",anchor:"The first paragraph."};

describe("screen adaptation checkpoints", () => {
  it("does not admit decisions inside a model proposal, including a forged read receipt", () => {
    for (const patch of [{accepted:true}, {steps:newScreenAdaptation().steps}, {sourceHash:"sha256:12345678"}]) {
      assert.equal(ProductionSetupUpdateSchema.safeParse({expectedRevision:1,adaptation:{step:"target",reason:"One cut",...patch}}).success,false);
    }
    assert.equal(ProductionSetupUpdateSchema.safeParse({expectedRevision:1, fields:{adaptation:newScreenAdaptation()}}).success,false);
    const underReview = decideAdaptation(decideAdaptation(proposeAdaptation(newScreenAdaptation(), {step:"target",reason:"One cut"}),"target","accept"),"target","reopen");
    assert.equal(underReview.steps.episodes, "review");
    const target = decideAdaptation(proposeAdaptation(underReview,{step:"target",reason:"A shorter cut"}),"target","accept");
    assert.throws(() => decideAdaptation(target,"spine","accept"), /propose this step/);
  });

  it("only Invent can cite an author message instead of a chapter", () => {
    const row = {id:"bell",kind:"thread",name:"A bell",verdict:"invent",reason:"A warning",chapters:[]};
    const quote = {messageId:"msg_01J8F3K2QW9VZX4N7M0RTYB6HC",quote:"Ring the old bell."};
    const valid = (verdict: object) => ProductionSetupUpdateSchema.safeParse({expectedRevision:1,adaptation:{step:"verdicts",verdicts:[verdict]}}).success;
    assert.equal(valid({...row,authorQuote:quote}),true);
    assert.equal(valid({...row,chapters:["crossing"]}),true);
    assert.equal(valid(row),false);
    assert.equal(valid({...row,authorQuote:quote,units:["a-bell"]}),false);
    for (const verdict of ["keep","cut","merge","show","expand"]) {
      assert.equal(valid({...row,verdict,authorQuote:quote}),false);
      assert.equal(valid({...row,verdict,chapters:["crossing"]}),true);
    }
    for (const bad of ["", "   ", "x".repeat(2001)]) assert.equal(valid({...row,authorQuote:{...quote,quote:bad}}),false);
  });

  it("switching a source keeps the accepted Target and drops the other story's outline", () => {
    const plan: ScreenAdaptationDraft = {...newScreenAdaptation(), targetReason:"One cut", units:[unit], steps:{target:"accepted",spine:"accepted",verdicts:"current",season:"todo",episodes:"todo"}};
    const draft = {...baseline(), adaptation:plan, scenes:[{key:"old",title:"Old scene"}], episodes:[{key:"opening",title:"An opening",scenes:["old"]}]};
    const next = applyProductionSetupUpdate(draft,{expectedRevision:1,fields:{source:{productionId:"another"}}});
    assert.deepEqual(next.adaptation?.steps,{target:"accepted",spine:"current",verdicts:"todo",season:"todo",episodes:"todo"});
    assert.equal(next.adaptation?.units,undefined);
    assert.deepEqual([next.scenes,next.episodes],[[],[]]);
    const original = applyProductionSetupUpdate(draft,{expectedRevision:1,fields:{source:null}});
    assert.equal(original.adaptation,undefined);
    assert.deepEqual(productionSetupProblems(original,[]),[]);
  });

  it("changing a signed film target reopens Target and flags its retained movements", () => {
    const draft = {...baseline(), kind:"film" as const, filmTarget:nollywoodTarget("single"), adaptation:{
      ...newScreenAdaptation(), steps:{target:"accepted",spine:"accepted",verdicts:"accepted",season:"accepted",episodes:"current"} as const,
    }};
    const changed = applyProductionSetupUpdate(draft,{expectedRevision:1,fields:{filmTarget:nollywoodTarget("parts")}});
    assert.equal(changed.adaptation?.steps.target, "current");
    assert.equal(changed.adaptation?.steps.season, "review");
    assert.equal(applyProductionSetupUpdate(draft,{expectedRevision:1,fields:{filmTarget:nollywoodTarget("single")}}).adaptation?.steps.season, "accepted");
  });

  it("bounds the record in UTF-8 independently of setup and rejects a 201st planned episode", () => {
    const units = Array.from({length:2000}, (_,i)=>({...unit,id:"beat-"+i,anchor:"海".repeat(120)}));
    assert.equal(ScreenAdaptationDraftSchema.safeParse({...newScreenAdaptation(),units}).success,false);
    assert.equal(ScreenAdaptationDraftSchema.safeParse({...newScreenAdaptation(),units:units.slice(0,10)}).success,true);
    const episodes = Array.from({length:201}, (_,i)=>({key:"ep-"+i,title:"The crossing",opens:"A door",closes:"A bell",chapters:["crossing"],seconds:90}));
    const seasons = Array.from({length:5},(_,i)=>({number:i+1,episodes:episodes.slice(i*50,(i+1)*50)}));
    const candidate = {expectedRevision:1, adaptation:{step:"season",season:{seasons,freeAfter:null,escalations:[],
      checks:{agency:"yes",beloved:"yes",hooks:"yes",absences:"yes",promises:"yes",limits:"yes"}}}};
    assert.equal(ProductionSetupUpdateSchema.safeParse(candidate).success,false);
    seasons.pop();
    assert.equal(ProductionSetupUpdateSchema.safeParse(candidate).success,true);
  });

  it("checks the ordered active source prose and ignores a retired chapter or a metadata-only change", () => {
    const source = {meta:{id:"source"},chapters:[{id:"opening",order:1,bodyHash:"body-a",hash:"file-a"},{id:"end",order:2,bodyHash:"body-b"}]};
    const stamp = screenAdaptationSourceHash(source);
    assert.equal(screenAdaptationSourceHash({...source,chapters:[{...source.chapters[0]!,hash:"updated-file"},source.chapters[1]!,{id:"old",order:0,retired:true}]}),stamp);
    assert.notEqual(screenAdaptationSourceHash({...source,chapters:[source.chapters[0]!,{...source.chapters[1]!,bodyHash:"edited"}]}),stamp);
    assert.notEqual(screenAdaptationSourceHash({...source,chapters:[source.chapters[0]!,{...source.chapters[1]!,order:0}]}),stamp);
  });
});
