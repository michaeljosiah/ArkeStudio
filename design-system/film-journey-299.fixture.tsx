// Bundled from packages/client/src by film-journey-299.client.mjs.
// The review owns its fixture in memory. There is no filesystem or provider transport.
import React from 'react';
import {createRoot} from 'react-dom/client';
import {MemoryRouter, Routes, Route, useParams} from 'react-router';
import {applyScorePatch, deriveRehearsalLines, stageShot, seedStoryPictureTimeline} from '@arke-studio/contracts';
import {__setBridgeForTest, __setStateForTest, __connectionStatusForTest} from './lib/store';

import {FIXTURE_STATE} from '../test/fixture-state';
import {SceneWorkspace} from './screens/scene-workspace/workspace';
import {ShotPage} from './screens/scene-workspace/shot-page';
import {CharacterDialog} from './screens/scene-workspace/character-dialog';
import {RichMarkdownEditor} from './components/editor/rich-markdown-editor';

const host=parent.studioReview;
const {view,selected,blocks,score,images,dark,durations}=host;
document.documentElement.classList.toggle('dark',dark);
const state=structuredClone(FIXTURE_STATE), world=state.world;
const production=world.productions[0], film='na-love-or-juju';
const when='2026-12-20T10:00:00Z';
Object.assign(world.meta,{name:'Na Love or Juju',slug:film});
world.changes=[];world.canon=[];world.proposals=[];world.artifacts=[];
const people=['ife','ade'];
world.sheets=['ife','ade','car'].map((id,i)=>({
  ...structuredClone(world.sheets.find(s=>s.type===(i===2?'location':'character'))),
  id,name:['Ife','Ade','Ade’s car'][i],canonRules:[],links:[],sections:[],version:3,voice:undefined,
  role:'In this scene',billing:'lead',region:'Lagos'
}));
state.app.manifest.models.push(voiceFixture);
people.forEach((id,i)=>{world.sheets[i].voice={provider:'elevenlabs',model:'eleven_v4',voiceId:'demo-'+id,assignedAtVersion:3};});
world.referenceKits=people.map(sheetId=>({sheetId,anchor:'head-front.png',mainPhoto:{file:'head-front.png',source:'legacy',sheetVersion:3,artDirectionVersion:3,acceptedAt:when},tiles:[{angle:'head-front',status:'locked',file:'head-front.png',sheetVersion:3}],compilations:[],looks:[]}));
world.productions=[production];
Object.assign(production.meta,{title:'Na Love or Juju',id:film,aspect:'16:9'});
const digest=async text=>'sha256:'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),b=>b.toString(16).padStart(2,'0')).join('');
const hashes=Object.fromEntries(await Promise.all(blocks.map(async b=>[b.id,await digest(b.text)])));
const shots=host.shots.map(({name,action,sec,camera},i)=>{
  const shot={id:'sh_0'+(i+1),number:i+1,title:name,durationSec:sec,
    description:action+' '+['@ade and @ife.','@ife beside @ade.','@ife and @ade.','@ade beside @ife.'][i],
    camera,covers:blocks.filter(b=>b.i===i).map(b=>({blockId:b.id,textDigest:hashes[b.id]})),
    ...(i===2?{}:{audio:{kind:'dialogue',speaker:i===1?'ife':'ade'}})};
  const staging=stageShot(shot,{cast:people,sets:[],durationSec:sec,aspect:'16:9'});
  staging.cast=staging.cast.map((f,j)=>({...f,pose:'sit',x:j?.55:-.55,z:0}));
  const x=[0,-.55,0,.55][i];
  // Shot 01 pushes in through the windscreen; the others hold. A blockout is there for the camera's move.
  staging.keys=staging.keys.map((key,k)=>({t:key.t,p:[x+.18,1.24,i===0?(k?2.85:3.6):2.9],l:[x,1.12,0],focalMm:i===0?35:62}));
  staging.sets=[...[-.55,.55].flatMap((x,j)=>[
    {name:people[j]+' seat',x,z:0,w:.78,h:.42,d:.64},
    {name:people[j]+' back',x,z:-.33,w:.78,h:1.22,d:.12}
  ]),{name:'Dashboard',x:0,z:.92,w:2.26,d:.28,h:.75}];
  shot.staging=host.stages[i]??staging;
  return shot;
});
const scene={id:'sc_05',number:5,slug:'suya-at-midnight',title:'Suya at Midnight',version:1,status:'accepted',
  cast:{ade:{added:when},ife:{added:when}},inherits:{location:'car',timeOfDay:'night'},
  script:{blocks:blocks.map(({i,...b})=>b)},shots,score};
production.sceneFiles={sc_05:'05-suya-at-midnight'};
production.scenes=[scene];production.treatment='';production.takeMediaInfo={};
const base=production.takes.find(t=>t.kind==='frame');
production.takes=shots.map((s,i)=>({...base,id:'tk_01JA00000000000000000000'+i+'1',kind:'frame',coversShots:[s.id],media:'board-'+i+'.png',prompt:s.description}));
production.selections=Object.fromEntries(shots.map((s,i)=>[s.id,{acceptedTakeId:production.takes[i].id,startFrameTakeId:production.takes[i].id,trimInSec:0}]));
production.reviews=[];
production.performanceReview={reviews:[],selections:{},reviewHash:null,selectionHash:null};
production.performances=deriveRehearsalLines(scene,world.sheets).filter(line=>!line.reason).map(line=>{
  const i=shots.findIndex(s=>s.id===line.shotId);
  const id='pf_01JA00000000000000000000'+i+'1';
  const target={productionId:film,sceneId:scene.id,sceneVersion:1,shotId:line.shotId,blockId:line.blockId,speakerSheetId:line.speakerSheetId,authoredTextHash:hashes[line.blockId]};
  if(!host.stale[i])production.performanceReview.selections[line.id]={performanceId:id,target,selectedAt:when,selectedBy:'user'};
  return {id,target,kind:'scratch',file:'line-'+i+'.wav',createdAt:when,recordedAt:when,provenance:{schemaVersion:1,outputHash:hashes[line.blockId],outputTechnical:{durationSec:durations[i]},qualityReport:{checks:{}}}};
});
production.timeline={status:'ready',timeline:seedStoryPictureTimeline(production)};
state.app.jobs=[];state.app.ledger=[];
window.fixtureMedia=path=>{
  const board=/board-(\d)/.exec(path), line=/line-(\d)/.exec(path);
  if(board)return images[board[1]];
  if(line)return host.audio[line[1]];
  return host.faces[path.includes('ife')?1:0];
};
function send(raw){
  const message=JSON.parse(raw),cmd=message.command;
  if(message.kind!=='scene-command')return host.notice('Offline preview · No service connected');
  if(cmd.kind==='set-score'){
    scene.score=applyScorePatch(scene.score,cmd.score,blocks.map(b=>b.id));
    host.onScore(scene.score);
  }else if(cmd.kind==='edit-stage'&&cmd.staging&&!cmd.blocking){
    const i=shots.findIndex(s=>s.id===cmd.shotId);
    shots[i].staging={...shots[i].staging,...cmd.staging};
    host.onKeep(i,shots[i].staging);
  }else host.notice('Preview only · This command needs Studio');
  scene.version++;
  queueMicrotask(()=>__setStateForTest(structuredClone(state)));
}
const bridge={platform:'test',connect(){},subscribe(){return ()=>{};},send,coordinatorHttpBase:()=>''};
window.arke=bridge;
__setBridgeForTest(bridge);__setStateForTest(state);__connectionStatusForTest('open');

function Script(){
  return <main style={{padding:'16px 6%',maxWidth:680,margin:'auto',fontFamily:'var(--font-sans)'}}>
    <style>{'.fy-rme__doc{min-height:24px!important;padding:0!important;font:16px/1.55 monospace!important}.fy-rme{min-height:0!important}.fy-rme__doc:focus{outline:1px solid var(--border);outline-offset:4px}'}</style>
    <strong>INT. ADE’S CAR — NIGHT</strong>
    {blocks.map(b=><section key={b.id} style={{margin:b.speaker?'14px auto 24px':'20px auto',width:b.speaker?'70%':'100%'}}>
      <b style={{fontSize:13,color:'var(--muted-foreground)'}}>{b.speaker?.toUpperCase()??'SHOT 0'+(b.i+1)+'  ·  '+shots[b.i].title}</b>
      <RichMarkdownEditor value={b.text} ariaLabel={b.id} onChange={value=>host.onText(b.i,b.speaker?1:0,value)}/>
    </section>)}
  </main>;
}
function Shot(){
  const {shotId}=useParams();
  React.useEffect(()=>host.onShot(shots.findIndex(s=>s.id===shotId)),[shotId]);
  return <ShotPage/>;
}
// Restore the selected line in the shipped Direct view, following scene navigation.
if(view==='t'){
  const observer=new MutationObserver(()=>{
    const items=document.querySelectorAll('.fy-score__block');
    if(!items.length)return;
    observer.disconnect();
    items[blocks.findLastIndex(b=>b.i===selected)]?.click();
    // The scene page's own switch chooses the Score's view; the Studio's copy of it is not shown.
    Array.from(document.querySelectorAll('[aria-label="Score view"] button')).find(b=>b.textContent===host.scoreView)?.click();
  });
  observer.observe(document.body,{childList:true,subtree:true});
  document.addEventListener('click',e=>{
    const block=e.target.closest('.fy-score__block');
    if(block)host.onShot(blocks[Array.from(document.querySelectorAll('.fy-score__block')).indexOf(block)]?.i);
  });
}
// Tell the scene page whether this screen offers Flow: it does not at phone width, and the page's switch follows.
if(view==='s'&&!host.preview){
  let offered;
  const report=()=>{
    const tabs=Array.from(document.querySelectorAll('.fy-sw__tab'),el=>el.textContent.trim());
    if(!tabs.length)return;
    const flow=tabs.includes('Flow');
    if(flow!==offered){offered=flow;host.onFlow?.(flow);}
  };
  new MutationObserver(report).observe(document.body,{childList:true,subtree:true});
}
// The Storyboard tab's switch on the scene page chooses the layout, or Flow, in the Studio screen.
if(view==='s'&&!host.preview&&host.boardView!=='List'){
  const observer=new MutationObserver(()=>{
    const pick=(selector,text)=>Array.from(document.querySelectorAll(selector)).find(el=>el.textContent.trim()===text);
    const target=host.boardView==='Flow'?pick('.fy-sw__tab','Flow'):pick('[aria-label="Storyboard layout"] button','Grid');
    if(!target)return;
    observer.disconnect();
    target.click();
  });
  observer.observe(document.body,{childList:true,subtree:true});
}
// Blocking opens on the Stage itself: the blocks and the camera's move are what the frame is for.
if(view==='r'&&host.preview!=='shot'){
  const observer=new MutationObserver(()=>{
    const stage=document.querySelector('.fy-swstage');
    if(!stage?.querySelector('canvas'))return;
    observer.disconnect();
    // Scroll this document only: scrollIntoView would also move the scene page that frames it.
    let box=stage.parentElement;
    while(box&&!(box.scrollHeight>box.clientHeight+1&&/auto|scroll/.test(getComputedStyle(box).overflowY)))box=box.parentElement;
    box??=document.scrollingElement;
    box.scrollTop+=stage.getBoundingClientRect().top-box.getBoundingClientRect().top-8;
  });
  observer.observe(document.body,{childList:true,subtree:true});
}
// Prototype-only reflow. Keep the shipped controls and order even on narrow screens.
const reviewStyle=document.createElement('style');
// One tab bar on the scene page (SPEC-069 R-46). The scene page already carries the scene's title, its tabs
// and each tab's switch, so the Studio screen inside it is shown without its own copy of them.
reviewStyle.textContent=`
  ${view==='t'?'.fy-sw__head,.fy-sw__toolbar {display:none !important} .fy-prodwrap {padding-top:12px !important}':view==='s'&&!host.preview?'.fy-sw__head,.fy-sw__tabs {display:none !important} .fy-prodwrap {padding-top:12px !important}':''}
  @media(max-width:760px){
    .fy-chardialog__panel {flex-direction:column;width:calc(100vw - 20px);max-height:calc(100vh - 20px)}
    .fy-chardialog__picture {width:100%;min-height:0;height:clamp(74px,20vh,160px)}
    .fy-chardialog__picture>img {object-position:50% 46%}
    .fy-linedoor {left:0;top:clamp(74px,20vh,160px)}
    [data-screen="scene-detail"] .fy-sw__rail {bottom:12px;right:12px;height:38px;min-height:38px}
    .fy-score__track .fy-score__block {padding:2px;word-break:normal}
    .fy-score__lane--ruler .fy-score__track>*:last-child {transform:translateX(-100%)}
    .fy-chardialog__body {padding:16px;gap:12px;flex:1 1 auto}
    .fy-chardialog__cards {gap:6px}
    .fy-chardialog__card {flex-basis:125px}
    .fy-chardialog__foot {flex-wrap:wrap}
    .fy-score__lane--ruler .fy-score__track {white-space:nowrap}
  }
`;
document.head.appendChild(reviewStyle);
const context={world,production,scene};
const path='/w/'+world.meta.worldId+'/p/'+film+'/scenes/sc_05';
const route=path+(view==='r'?'/shots/'+shots[selected].id+(host.preview==='shot'?'':'?view=stage'):view==='s'?host.preview?'?view=preview':'?view=storyboard':'?view=score&beat=1');
function Root(){
  if(view==='p')return <Script/>;
  if(view==='q')return <CharacterDialog {...context} sheetId={selected===1?'ife':'ade'} onClose={host.closeActor} onWrite={()=>false}/>;
  return <div className="fy-app fy-production-app" data-scene-route="true" data-deep-phone="true">
    <div className="fy-prod"><div className="fy-prodwrap">
      <Routes>
        <Route path="/w/:worldId/p/:prodId/scenes/:sceneId/shots/:shotId" element={<Shot/>}/>
        <Route path="*" element={<SceneWorkspace {...context}/>}/>
      </Routes>
    </div></div>
  </div>;
}
createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={[route]}><Root/></MemoryRouter>);
