import assert from "node:assert/strict";
import { it } from "node:test";
import { dramaSoundPlan, ulid, type EpisodeScript } from "@arke-studio/contracts";
import { applySoundEdits, designDramaDraft, soundDesignBrief } from "../../src/productions/drama-sound-design.js";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { MarkdownFile } from "../../src/world/text-files.js";
import { createProduction } from "../../src/productions/ops.js";
import { saveEpisodeScript } from "../../src/productions/audio-drama.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";

const draft: EpisodeScript = { episode: 2, version: 1, title: "Below the step", blocks: [
  { id: ulid(), kind: "heading", place: "At the stair" },
  { id: ulid(), kind: "dialogue", speaker: "keeper", words: "Stand there." },
  { id: ulid(), kind: "sound", heard: "Boots stop." },
  { id: ulid(), kind: "narration", words: "She took the key." },
] };
const design = { route: "mix", perspective: "Through her boots.", exit: "Stops when she steps away.", listenFor: "The last word is clear.", motif: "iron" };
const cue = { kind: "sound", heard: "Iron taps.", design };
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
    return {edits:[{at:3,operation:"replace",cue}]};
  },signal);
  assert.equal(designed.blocks[2]?.kind,"sound");
  assert.equal(designed.blocks.flatMap(b => "design" in b ? [b.design?.motif] : [])[0],"iron");
  assert.match(JSON.stringify((await designDramaDraft(store,action,null,signal)).blocks.at(-1)),/Sound design pending/);
});
