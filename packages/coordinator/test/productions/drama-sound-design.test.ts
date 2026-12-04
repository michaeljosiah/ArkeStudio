import assert from "node:assert/strict";
import { it } from "node:test";
import { audioPassageId, audioSamples, dramaSoundPlan, episodeAudioScript, episodeScriptText, newAudioClip, ulid, type AudioStudioSnapshot, type EpisodeScript } from "@arke-studio/contracts";
import { applySoundEdits, designDramaDraft, soundDesignBrief } from "../../src/productions/drama-sound-design.js";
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
  assert.throws(() => applySoundEdits(draft, { edits: [{at:2,operation:"remove"}] }, new Set()), /unkept sound/);
  assert.throws(() => applySoundEdits(draft, { edits: [{at:3,operation:"replace",cue}] }, new Set([draft.blocks[2]!.id])), /unkept sound/);
  assert.throws(() => applySoundEdits(draft, { edits: [{at:1,operation:"after",cue:{...cue,kind:"ambience",design:{...design,route:"scene"}}}] }, new Set()), /mix track/);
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
it("runs an isolated text pass on new speech, carries earlier cues, and keeps an unavailable pass visible", async () => {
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
  const designed = await designDramaDraft(store,action,async input => {
    assert.equal(input.agent,"drama-sound-designer");assert.deepEqual(input.images,[]);
    assert.match(input.prompt,/EARLIER SOUND/);assert.match(input.prompt,/Boots stop/);assert.match(input.prompt,/She took the key/);
    return {scoreBrief:"Low cello marks recognition.",edits:[{at:3,operation:"replace",cue}]};
  },signal);
  assert.equal(designed.blocks[2]?.kind,"sound");
  assert.equal(designed.blocks.flatMap(b => "design" in b ? [b.design?.motif] : [])[0],"iron");
  let attempts = 0;
  const corrected = await designDramaDraft(store,action,async input => {
    if (++attempts === 1) return {edits:[{at:1,operation:"before",cue}]};
    assert.match(input.prompt,/Row 1: a cue needs an anchor/);
    return {scoreBrief:"Low cello marks recognition.",edits:[{at:3,operation:"replace",cue}]};
  },signal);
  assert.equal(attempts,2);
  assert.equal(corrected.blocks[2]?.kind,"sound");
  assert.match(JSON.stringify((await designDramaDraft(store,action,null,signal)).blocks.at(-1)),/Sound design pending/);
});

it("places a musical variation exactly once and routes an exact recording or split cue to the mix", () => {
  const start = {kind:"dialogue" as const, id:ulid(), speaker:"keeper", words:"I know those marks."};
  const stop = {...start, id:ulid(), words:"It's here again."};
  const music = {kind:"music" as const,id:ulid(),heard:"Two low cello notes.",purpose:"Recognition",until:stop.id,
    design:{route:"scene" as const,motif:"handwriting",perspective:"Close to the listener.",exit:"Fade before the answer.",listenFor:"The answer lands in quiet."}};
  const plan = (middle: EpisodeScript["blocks"], cue = music) => dramaSoundPlan([draft.blocks[0]!,cue,start,...middle,stop])[0]!;
  const native = plan([]); assert.deepEqual(native.mixCueIds,[]);
  const prompt = native.takes[0]!.prompt;
  assert.ok(prompt.indexOf(music.heard) < prompt.indexOf(start.words));
  assert.ok(prompt.indexOf("has ended") > prompt.indexOf(start.words) && prompt.indexOf("has ended") < prompt.indexOf(stop.words));
  const split = plan([{...start,id:ulid(),words:"the harbour ".repeat(240)}]);
  const recording = {...music,soundArtifact:"approved-cello"};
  for (const mixed of [split,plan([],recording)]) {
    assert.deepEqual(mixed.mixCueIds,[music.id]); assert.ok(mixed.takes.every(t => !t.prompt.includes(music.heard) && t.prompt.length<=2048));
  }
});

it("keeps a shared brief even on a silent episode and resolves only matching kept motif recordings", () => {
  const text = "Dry bowed cello. Two rising notes for recognition.";
  const recordings = new Map([["kept-cello","recognition"]]);
  const first = applySoundEdits(draft,{scoreBrief:text,edits:[]},new Set(),{recordings});
  assert.throws(() => applySoundEdits(draft,{edits:[]},new Set(),{recordings}),/even when/);
  const note = first.blocks.at(-1);
  assert.ok(note?.kind === "note" && note.text.endsWith(text));
  const result = {edits:[{at:2,operation:"before",cue:{kind:"music",heard:"Bowed cello.",purpose:"Recognition.",
    design:{...design,motif:"recognition"},stopBefore:4,entryWords:"Stand there.",exitWords:"She took the key.",reuseRecording:"kept-cello"}}]};
  const next = applySoundEdits(draft,result,new Set(),{brief:note.text,recordings});
  assert.equal(next.blocks.filter(b => b.kind === "note").length,0);
  const cue = next.blocks[1]; assert.ok(cue?.kind === "music" && cue.soundArtifact === "kept-cello");
  assert.throws(()=>applySoundEdits(draft,result,new Set(),{brief:text,recordings:new Map()}),/listed recording/);
  assert.throws(()=>applySoundEdits(draft,{edits:[{...result.edits[0],cue:{...result.edits[0]!.cue,exitWords:"Wrong scene."}}]},new Set(),{brief:text,recordings}),/exactly/);
});

it("spots an already kept episode from a brief filed out of episode order", async () => {
  const store = await WorldStore.open(await makeTempWorld());
  closeOnCleanup(() => store.close());
  const id = await createProduction(store,{title:"Harbour",medium:"story",productionKind:"audio-drama"});
  const score = "Production score brief · Two low notes at recognition.";
  await saveEpisodeScript(store,id,{episode:4,title:"Later",baseHash:null,blocks:[{kind:"note",id:ulid(),text:score}]});
  const {hash} = await saveEpisodeScript(store,id,{episode:2,title:"Earlier",baseHash:null,blocks:draft.blocks});
  const result = await designDramaDraft(store,{kind:"production-episode-script",productionId:id,episode:2,title:"Earlier",
    blocks:draft.blocks,baseHash:hash,checkReceiptIds:[],scoreReview:true},async ({prompt})=>{
    assert.ok(prompt.includes(score));
    return {edits:[]};
  },store.closingSignal);
  assert.deepEqual(result.blocks,draft.blocks);
  assert.equal(result.scoreReview,undefined);
});
