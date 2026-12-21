// Re-register the approved, executable frames in the master without duplicating client bundles.
// Run after film-journey-299.mjs, then check-master.mjs --record and build-review.mjs.
import { readFileSync,writeFileSync } from 'node:fs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const write=(name,text)=>writeFileSync(new URL(name,import.meta.url),text);
const notes=read('film-journey-299.notes.md');
const frames=[...notes.matchAll(/^\| \[(299[a-z])\]\([^)]*\) \| (.+?) \|$/gm)].map(([,id,title])=>({id,title}));
if(frames.length!==25||new Set(frames.map(f=>f.id)).size!==25)throw Error('Expected 299a–t and 299v–z');
// The notes' status line says whether this draw is approved or still proposed, and the master says the same.
const proposed=/proposed/i.test(notes.split(/\r?\n/)[2]);
const state=proposed?'Fifth draw proposed 21 December 2026, awaiting the owner':'Approved by the owner';
const rules=notes.split('## Interaction rules')[1].split('## Boundaries')[0].trim().split(/\n(?=\d+\. )/).slice(1).map(r=>r.replace(/\n +/g,' '));
if(rules.length!==11)throw Error('Review the rule count');
rules.push('12. Existing functionality takes precedence over omissions. Require specific owner approval for any reduction. Inventory commands and prove preservation before rollout.');
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const file='film-journey-299.review.html';
const turn=`<section class="dv-turn" id="t299"><div class="dv-thd"><a class="dv-tid" href="#t299">299</a><span class="dv-tname">Direct a scene in Na Love or Juju</span></div>
<p class="dv-next">21 December 2026 · ${state} · ${frames.length} interactive frames · Build the Studio panels with <code>node design-system/film-journey-299.mjs</code>. <a href="${file}">Open review</a> · <a href="film-journey-299.notes.md">Preservation inventory</a></p>
<div class="dv-opts">${frames.map(({id,title})=>`<div class="dv-opt" id="${id}"><div class="dv-olabel"><a class="dv-oid" href="#${id}">${id}</a>${esc(title)}</div><div class="dv-card" style="width:1360px;max-width:none"><div data-screen-label="${id} ${esc(title)}" style="width:1360px;height:900px"><iframe loading="lazy" title="${id} ${esc(title)}" src="${file}#${id}" style="border:0;width:100%;height:100%"></iframe></div></div></div>`).join('\n')}</div>
${rules.map(r=>'<p class="dv-rule">'+esc(r)+'</p>').join('\n')}</section>\n`;
let master=read('Arke Studio.dc.html');
const below=master.indexOf('<section class="dv-turn" id="t298">');
const start=master.indexOf('<section class="dv-turn" id="t299">');
if(below<0||start>=0&&master.indexOf('<section class="dv-turn"',start+1)!==below)throw Error('Unexpected master order');
write('Arke Studio.dc.html',master.slice(0,start<0?below:start)+turn+master.slice(below));
let build=read('build-review.mjs').replace(/  \/\/ BEGIN JOURNEY 299[\s\S]*?  \/\/ END JOURNEY 299\r?\n/,'').replace(/  \{ file: "film-journey-299.review.html".*\r?\n/,'');
const rows=frames.map(({id,title})=>'  '+JSON.stringify({group:'Direct a scene · turn 299',screen:title,frame:id,route:'World / Production / Film',status:'drawn',checked:'2026-12-21',controls:[],notes:[(proposed?state:'Approved 21 December 2026')+'. Existing functionality takes precedence over prototype omissions.']})+',').join('\n');
if(!build.includes('const SCREENS = [')||!build.includes('const PAGES = ['))throw Error('Review index moved');
build=build.replace('const SCREENS = [','const SCREENS = [\n  // BEGIN JOURNEY 299\n'+rows+'\n  // END JOURNEY 299').replace('const PAGES = [','const PAGES = [\n  { file: "film-journey-299.review.html", what: "Turn 299 · Direct a scene in Na Love or Juju. Build the Studio panels with node design-system/film-journey-299.mjs.", state: "'+(proposed?'fifth draw proposed 21 December 2026':'approved 21 December 2026')+' · design only" },');
write('build-review.mjs',build);
