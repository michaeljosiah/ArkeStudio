// Re-register the approved, executable frames in the master without duplicating client bundles.
// Run after film-animatic-303.mjs, then check-master.mjs --record and build-review.mjs.
import { readFileSync,writeFileSync } from 'node:fs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const write=(name,text)=>writeFileSync(new URL(name,import.meta.url),text);
const notes=read('film-animatic-303.notes.md');
const frames=[...notes.matchAll(/^\| \[(303[a-h]) · ([^\]]+)\]\([^)]*\)/gm)].map(([,id,title])=>({id,title}));
if(frames.length!==8||new Set(frames.map(f=>f.id)).size!==8)throw Error('Expected 303a–h');
const rules=notes.split('## Interaction rules')[1].split('## Preservation inventory')[0].trim().split(/\r?\n(?=\d+\. )/).slice(1);
// The notes' status line says whether this draw is approved or still proposed, and the master says the same.
const proposed=/proposed/i.test(notes.split(/\r?\n/)[2]);
const state=proposed?'Second draw proposed 21 December 2026, awaiting the owner':'Approved by the owner';
if(rules.length!==8)throw Error('Review the rule count');
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const file='film-animatic-303.review.html';
const turn=`<section class="dv-turn" id="t303"><div class="dv-thd"><a class="dv-tid" href="#t303">303</a><span class="dv-tname">Review the animatic in Na Love or Juju</span></div>
<p class="dv-next">21 December 2026 · ${state} · ${frames.length} interactive frames · Build the animatic with <code>node design-system/film-animatic-303.mjs</code>. <a href="${file}">Open review</a> · <a href="film-animatic-303.notes.md">Preservation inventory</a></p>
<div class="dv-opts">${frames.map(({id,title})=>`<div class="dv-opt" id="${id}"><div class="dv-olabel"><a class="dv-oid" href="#${id}">${id}</a>${esc(title)}</div><div class="dv-card" style="width:1360px;max-width:none"><div data-screen-label="${id} ${esc(title)}" style="width:1360px;height:1010px"><iframe loading="lazy" title="${id} ${esc(title)}" src="${file}#${id}" style="border:0;width:100%;height:100%"></iframe></div></div></div>`).join('\n')}</div>
${rules.map(r=>'<p class="dv-rule">'+esc(r)+'</p>').join('\n')}</section>\n`;
let master=read('Arke Studio.dc.html');
const below=master.indexOf('<section class="dv-turn" id="t299">');
const start=master.indexOf('<section class="dv-turn" id="t303">');
if(below<0||start>=0&&master.indexOf('<section class="dv-turn"',start+1)!==below)throw Error('Unexpected master order');
write('Arke Studio.dc.html',master.slice(0,start<0?below:start)+turn+master.slice(below));
let build=read('build-review.mjs').replace(/  \/\/ BEGIN ANIMATIC 303[\s\S]*?  \/\/ END ANIMATIC 303\r?\n/,'').replace(/  \{ file: "film-animatic-303.review.html".*\r?\n/,'');
const rows=frames.map(({id,title})=>'  '+JSON.stringify({group:'Review the animatic · turn 303',screen:title,frame:id,route:'World / Production / Film',status:'drawn',checked:'2026-12-21',controls:[],notes:[(proposed?state:'Approved 21 December 2026')+'. Existing functionality takes precedence over prototype omissions.']})+',').join('\n');
if(!build.includes('const SCREENS = [')||!build.includes('const PAGES = ['))throw Error('Review index moved');
build=build.replace('const SCREENS = [','const SCREENS = [\n  // BEGIN ANIMATIC 303\n'+rows+'\n  // END ANIMATIC 303').replace('const PAGES = [','const PAGES = [\n  { file: "film-animatic-303.review.html", what: "Turn 303 · Review the animatic in Na Love or Juju. Build the Studio panels with node design-system/film-animatic-303.mjs.", state: "'+(proposed?'second draw proposed 21 December 2026':'approved 21 December 2026')+' · design only" },');
write('build-review.mjs',build);
