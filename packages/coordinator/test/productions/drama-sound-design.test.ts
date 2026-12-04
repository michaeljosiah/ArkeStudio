import assert from "node:assert/strict";
import { it } from "node:test";
import { audioPassageId, audioSamples, dramaSoundPlan, episodeAudioScript, episodeScriptText, newAudioClip, ulid, type AudioStudioSnapshot, type EpisodeScript } from "@arke-studio/contracts";
import { applySoundEdits, designDramaDraft, soundDesignBrief } from "../../src/productions/drama-sound-design.js";
import { checkListeningReview, applyPerformanceEdits } from "../../src/productions/drama-listening-review.js";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { MarkdownFile } from "../../src/world/text-files.js";
import { createProduction } from "../../src/productions/ops.js";
import { saveEpisodeScript } from "../../src/productions/audio-drama.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";
import { dramaSoundRows } from "../../src/world-chat/drama-sound-reads.js";
import { episodeScriptRuns } from "../../src/publications/drama.js";

const draft: EpisodeScript = { episode: 2, version: 1, title: "Below the step", blocks: [
  { id: ulid(), kind: "heading", place: "At the stair" },
  { id: ulid(), kind: "dialogue", speaker: "keeper", words: "Stand there." },
  { id: ulid(), kind: "sound", heard: "Boots stop." },
  { id: ulid(), kind: "narration", words: "She took the key." },
] };
const design = { route: "mix", perspective: "Through her boots.", exit: "Stops when she steps away.", listenFor: "The last word is clear.", motif: "iron" };
const cue = { kind: "sound", heard: "Iron taps.", design };
it("prints the effect and its listening perspective on consecutive lines in both production scripts", () => {
  const script = applySoundEdits(draft,{edits:[{at:3,operation:"replace",cue}]},new Set());
  const expected = ["SOUND · Iron taps.",design.perspective + " " + design.exit];
  const txt = episodeScriptText(script.title,script.episode,script.blocks,id => id);
  assert.ok(txt.includes(expected.map(line => "     " + line).join("\n")));
  const pdf = episodeScriptRuns("Harbour",script.title,script.episode,script.blocks,id => id);
  assert.deepEqual(pdf.filter(r => r.style === "context").map(r => r.text),expected);
  assert.ok(!txt.includes(design.listenFor));
});
it("anchors each cue to its scene, sends each sound by one route and preserves spoken lines", () => {
  const script = applySoundEdits(draft, { edits: [
    { at: 3, operation: "replace", cue },
    { at: 4, operation: "before", cue: { ...cue, heard: "A key clicks.", design: { ...design, route: "scene" } } },
  ] }, new Set());
  const [scene] = dramaSoundPlan(script.blocks);
  assert.match(scene!.takes[0]!.prompt, /A key clicks/); assert.doesNotMatch(scene!.takes[0]!.prompt, /Iron taps/);
  assert.deepEqual(scene!.cues.map(c => [c.route,c.after,c.before]), ["mix","scene"].map(r => [r,draft.blocks[1]!.id,draft.blocks[3]!.id]));
  assert.deepEqual(scene!.mixCueIds, [draft.blocks[2]!.id]);
  assert.equal(scene!.cues[0]!.id,draft.blocks[2]!.id);
  assert.throws(() => applySoundEdits(draft, { edits: [{at:2,operation:"remove"}] }, new Set()), /editable sound/);
  assert.throws(() => applySoundEdits(draft, { edits: [{at:3,operation:"replace",cue}] }, new Set([draft.blocks[2]!.id])), /editable sound/);
  assert.throws(() => applySoundEdits(draft, { edits: [{at:1,operation:"after",cue:{...cue,kind:"ambience",design:{...design,route:"scene"}}}] }, new Set()), /mix track/);
});
it("retimes a placed recording while preserving its event, requirement and artifact", () => {
  const id = ulid();
  const script: EpisodeScript = {...draft,blocks:[draft.blocks[0]!,{id,kind:"ambience",heard:"Room air.",soundArtifact:"room-wav",required:true},...draft.blocks.slice(1)]};
  const kept = new Set([id]);
  const retime = (heard: string) => applySoundEdits(script,{edits:[{at:2,operation:"replace",cue:{kind:"ambience",heard,design,stopBefore:4}}]},kept);
  const bed = retime("Room air.").blocks[1]!;
  assert.ok(bed.kind === "ambience" && bed.id === id && bed.required && bed.soundArtifact === "room-wav" && bed.until === script.blocks[3]!.id);
  assert.throws(() => retime("A new crowd."),/recorded event/);
  assert.throws(() => applySoundEdits(script,{edits:[{at:2,operation:"remove"}]},kept),/recorded event/);
});
it("splits a scene within Seed's prompt and reference limits, preserving every spoken word", () => {
  const blocks: EpisodeScript["blocks"] = Array.from({length:8},(_,i) => ({kind:"dialogue",id:ulid(),speaker:"worker-"+i,words:i===7 ? "the iron gives ".repeat(220).trim() : "Here."}));
  const takes = dramaSoundPlan(blocks)[0]!.takes;
  assert.ok(takes.length >= 3);
  assert.ok(takes.every(t => t.voices.length <= 6 && t.prompt.length <= 2048));
  const words = takes.flatMap(t => [...t.prompt.matchAll(/“([^”]+)”/g)].map(m => m[1])).join(" ");
  assert.equal(words,blocks.map(b => "words" in b ? b.words : "").join(" "));
});
it("places the listening gap after the whole split performance", () => {
  const script = episodeAudioScript("script",draft.blocks);
  const passages = script.passages.map(p => ({...p,id:audioPassageId(p.key,p.textHash)}));
  const clip = (id: string, passage: number, start: number, length: number) => {
    const samples = audioSamples(length);
    const source = {file:id+".wav",hash:"sha256:"+"0".repeat(64),samples,rate:48000,channels:1,label:id};
    return {...newAudioClip(id,"voice",source,samples),role:"speech" as const,passageId:passages[passage]!.id,placement:{kind:"fixed" as const,at:audioSamples(start)}};
  };
  const studio: AudioStudioSnapshot = {base:"0".repeat(64),revision:0,undo:null,redo:null,script:{...script,passages:[...script.passages]},passages:[],library:[],
    state:{manuscriptHash:script.hash,passages,tracks:[{id:"voice",name:"Voice",muted:false,gainDb:0}],omissions:[],master:{targetLufs:-18,ceilingDb:-1.5},
      clips:[clip("line:"+passages[0]!.key,0,0,2),clip("later-fragment",0,2,3),clip("line:"+passages[1]!.key,1,7,2)]}};
  const row = dramaSoundRows(draft,script.hash,studio).find(r => r.key.startsWith("sound-cue:"));
  assert.ok(row);
  assert.deepEqual((row.value as {interval:unknown}).interval,{fromSec:5,toSec:7});
});
it("carries a scripted interruption across a take boundary and only at the interrupted line's end", () => {
  const blocks: EpisodeScript["blocks"] = Array.from({length:6},(_,i) => ({kind:"dialogue",id:ulid(),speaker:"role-"+i,words:"Here.",cut:i===5}));
  blocks.push({kind:"dialogue",id:ulid(),speaker:"new-voice",words:"Hold it.",overlapsPrevious:true});
  const [first,second] = dramaSoundPlan(blocks)[0]!.takes;
  assert.match(first!.prompt,/next voice cuts you off/);
  assert.match(second!.prompt,/Break in over the preceding voice/);
  assert.equal(second!.overlapsPreviousTake,true);
  const long = dramaSoundPlan([{kind:"dialogue",id:ulid(),speaker:"worker",words:"listen ".repeat(500).trim(),cut:true},blocks[6]!])[0]!.takes;
  assert.doesNotMatch(long[0]!.prompt,/next voice cuts you off/);
  assert.equal(long.filter(t => t.prompt.includes("next voice cuts you off")).length,1);
});
it("reviews every episode and checks the exact repaired performance before presenting it", async () => {
  const store = await WorldStore.open(await makeTempWorld());
  closeOnCleanup(() => store.close());
  const id = await createProduction(store,{title:"Harbour",medium:"story",productionKind:"audio-drama"});
  await saveEpisodeScript(store,id,{episode:1,title:"The first shift",baseHash:null,blocks:draft.blocks});
  const story = store.getBundle().productions.find(p => p.meta.id === "the-ledger-of-nights")!;
  const chapter = story.chapters[0]!;
  const source = {story:story.meta.id,chapter:chapter.id,version:chapter.version ?? 1,hash:chapter.hash};
  const { prompt } = await soundDesignBrief(store,id,{...draft,blocks:[{kind:"heading",id:ulid(),place:"The stair",source},...draft.blocks.slice(1)]});
  const file = chapter.file.endsWith(".md") ? chapter.file : chapter.file + ".md";
  const original = MarkdownFile.parse(await readFile(join(store.dir,"productions",story.meta.id,"chapters",file),"utf8")).body;
  assert.ok(prompt.includes(JSON.stringify(original)), "the complete chapter reaches the isolated pass");
  const action = {kind:"production-episode-script" as const,productionId:id,episode:2,title:draft.title,blocks:draft.blocks,baseHash:null,checkReceiptIds:[]};
  const signal = new AbortController().signal;
  const review = (fixes: {at:number;reason:string}[] = []) => ({scenes:[{at:1,perspective:"At the stair.",movement:"The boots stop.",voices:"Give the key to the keeper.",thresholds:[],fixes}]});
  const agents: string[] = [];
  const designed = await designDramaDraft(store,action,async input => {
    agents.push(input.agent);
    assert.equal(input.model,"provider/flagship");
    assert.deepEqual(input.images,[]);
    assert.match(input.prompt,/EARLIER SOUND/);
    if (agents.length === 1) return review([{at:4,reason:"Let the keeper ask for the key in the pause."}]);
    if (agents.length === 2) return {edits:[{at:3,operation:"replace",cue}],notes:[],speech:[{at:4,beats:[{kind:"dialogue",speaker:"keeper",words:"The key, please."}]}]};
    assert.match(input.prompt,/The key, please/);
    assert.match(input.prompt,/Iron taps/);
    return review();
  },signal,"provider/flagship");
  assert.deepEqual(agents,["drama-sound-designer","story-writer","drama-sound-designer"]);
  assert.equal(designed.blocks[3]?.kind,"dialogue");
  const existing = store.getBundle().productions.find(p => p.meta.id === id)!.episodeScripts![0]!;
  const kept = {...action,episode:1,baseHash:existing.hash,blocks:existing.script.blocks};
  await assert.rejects(designDramaDraft(store,kept,null,signal),/listening review incomplete.*harness/i);
  const roles: string[] = [];
  const lean = await designDramaDraft(store,{...kept,listeningBrief:"Leave the key to the actor.",maxNarrationWords:0},async input => {
    roles.push(input.agent);
    assert.match(input.prompt,/Leave the key to the actor/);
    if (input.agent === "story-writer") {
      assert.match(input.prompt,/agreed maximum is 0/);
      return {edits:[],notes:[],speech:[{at:4,beats:[]}]};
    }
    return review();
  },signal);
  assert.deepEqual(roles,["drama-sound-designer","story-writer","drama-sound-designer"]);
  assert.ok(!lean.blocks.some(b => b.kind === "narration"));
  assert.ok(!("listeningBrief" in lean) && !("maxNarrationWords" in lean));
  let tries = 0;
  await assert.rejects(designDramaDraft(store,kept,async () => {tries++;return {scenes:[]};},signal),/every scene/);
  assert.equal(tries,2);
  const stopped = new AbortController();
  await assert.rejects(designDramaDraft(store,kept,async () => {stopped.abort();return review();},stopped.signal),{name:"AbortError"});
});

it("holds an exterior bed at a shut door and refuses cross-scene spill even when a reviewer misses it", () => {
  const script: EpisodeScript = {...draft,blocks:[
    draft.blocks[0]!,{kind:"ambience",id:ulid(),heard:"The market.",until:draft.blocks[3]!.id},draft.blocks[1]!,draft.blocks[2]!,
    {kind:"heading",id:ulid(),place:"Inside"},draft.blocks[3]!,
  ]};
  const scene = {at:1,perspective:"From the chair.",movement:"The door shuts.",voices:"She can whisper.",thresholds:[{at:3,continues:[]}],fixes:[]};
  const room = {...scene,at:5,thresholds:[]};
  const checked = (first = scene) => checkListeningReview(script,{scenes:[first,room]});
  assert.match(checked().join(" "),/Row 2: end the ambience.*row 3/i);
  assert.match(checkListeningReview(script,{scenes:[scene,{...room,thresholds:[{at:5,continues:[2]}]}]}).join(" "),/end the ambience/);
  assert.throws(() => checked({...scene,at:5}),/Expected scene/);
  assert.throws(() => checkListeningReview(script,{scenes:[{...scene,thresholds:[{at:3,continues:[4]}]},room]}),/active ambience/);
  const bed = script.blocks[1]!;
  assert.ok(bed.kind === "ambience");
  bed.until = script.blocks[2]!.id;
  assert.deepEqual(checked(),[]);
  assert.deepEqual(checkListeningReview(script,{scenes:[{...scene,thresholds:[{at:3,continues:[2]}]},room]}),[]);
  const voice = script.blocks[2]!;
  assert.ok(voice.kind === "dialogue");
  voice.channel = "radio";
  const beat = {kind:"dialogue",speaker:voice.speaker,words:"Stay."};
  const split = applyPerformanceEdits(script,script,{notes:[],speech:[{at:3,beats:[beat,beat]}]});
  assert.deepEqual(split.blocks.slice(2,4).map(b => "channel" in b ? b.channel : null),["radio","radio"]);
  assert.equal(applyPerformanceEdits(script,script,{notes:[],speech:[{at:6,beats:[]}]}).blocks.length,5);
  assert.throws(() => applyPerformanceEdits(script,script,{notes:[],speech:[{at:3,beats:[]}]}),/Only redundant narration/);
  assert.throws(() => applyPerformanceEdits(script,script,{notes:[],speech:[{at:3,beats:[{kind:"dialogue",speaker:"stranger",words:"I came in."}]}]}),/already present/);
});
