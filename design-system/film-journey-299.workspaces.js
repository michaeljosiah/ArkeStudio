// Turn 299p–v. UI fixtures only. All edits live in the current review example.
const additions = [
  ['Screenplay editor','Edit an action or a line on the page. Use the novel editor in a film block. Compare a draft with the original. The sample stays in this tab.'],
  ['Performances','Open the existing character dialog, then Listen & compare. Open Generate for Ife and compare the two offline readings. This is a local recording sample, never a provider submission.'],
  ['Blocking','Use the existing Stage. Try the camera and inspector. Plan remains available on the scene. Network operations are disconnected.'],
  ['Storyboard tools','Switch between grid, list and Flow. Choose a shot and inspect its drawing, camera or blockout.'],
  ['Direction','Switch between Normal, a printable HTML report and JSON. Change how a line is played. Read, Direct and Sound use the same Arke Score.'],
  ['Arke Score JSON','Change a playing note or try the sample change. Validate it, compare the affected fields and apply. Resolved data and the outgoing request are read-only.'],
  ['Scene navigation','Pick a shot and move between workspaces. Use the breadcrumbs to return to Episode 1, then open scene 05 again.']
];
const soundFiles = ['assets/film-journey-299-ade1.wav','assets/film-journey-299-ife1.wav','assets/film-journey-299-ife2.wav','assets/film-journey-299-ade2.wav'];
const lengths=[1.1,1.2,1.8,1.4];
const safe = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
let baseline;
const keys=['blk_ade_01','blk_ife_01','blk_touch','blk_ade_02'];
const copy = value => JSON.parse(JSON.stringify(value));
let original, draft, modes, direction, jsonDraft, jsonBase, chosen, previewPlayer, soundQueue;
const playingFor = i => direction.lines?.[keys[i]]?.playing??'';
function resetStudio(){
  original ??= copy(shots);
  shots.splice(0,4,...copy(original));
  modes={p:'Write',q:'Lines',r:'Stage',s:'Grid',t:'Direct',u:'Authored'};
  draft=original.map(s=>[s[4],s[3]]);
  direction={goingIn:'Ife notices a fleck of pepper on Ade’s lip.',
    beats:[{id:'bt_pepper',name:'The last fleck of pepper',from:'blk_act_00',intent:'Let an ordinary gesture linger a moment too long.'}],
    lines:Object.fromEntries(original.flatMap((s,i)=>[
      ...(i===2?[]:[['blk_act_0'+i,{sec:[1,1,0,1.6][i]}]]),
      [keys[i],{playing:s[5],sec:i===2?3:lengths[i]}]
    ]))};
  baseline=copy(direction);
  chosen=new Set();
  jsonBase=jsonDraft=undefined;
  dirtyLayouts=new Set();prior=candidate=null;report=false;
  actorOpen=true;stages={};preview=false;

}
const modeBar=(list,action='')=>`<div class="tools"><div class="switch">${list.map(label=>btn(label,'mode:'+label,modes[page==='c'?'t':page]===label?'on':'')).join('')}</div>${action}</div>`;
const group=(list)=>`<div class="actions">${list.map(([name,key,style])=>btn(name,key,style)).join('')}</div>`;
const focusStrip=()=>`<div class="filmstrip">${shots.map(([time,label],i)=>btn(panel(i)+`<span><b>${n(i+1)} · ${label}</b><small>${time}</small></span>`,'select:'+i,i===shot?'highlight':'')).join('')}</div>`;
const section=(title,body)=>`<aside class="side"><h2>${title}</h2>${body}</aside>`;
const areas=(content,side)=>`<div class="areas"><div>${content}</div>${side}</div>`;
const issueNote=()=>chosen.size?`<div class="notice">Draft changes · Review ${Array.from(chosen).sort().map(i=>'shot '+n(i+1)).join(', ')} before using this edit.</div>`:'';
function markShot(i){
  const before=original[i];
  const affected=[keys[i],'blk_act_0'+i].some(id=>{
    const now=direction.lines[id],then=baseline.lines[id];
    return Object.keys({...now,...then}).some(k=>k!=='sec'&&pretty(now?.[k])!==pretty(then?.[k]));
  });
  if(affected||pretty(direction.beats)!==pretty(baseline.beats)||dirtyLayouts.has(i)||draft[i][0]!==before[4]||draft[i][1]!==before[3]||playingFor(i)!==before[5]||
    direction.goingIn!=='Ife notices a fleck of pepper on Ade’s lip.')chosen.add(i);
  else chosen.delete(i);
}
function setDirection(next){
  direction=copy(next);
  shots.forEach((s,i)=>{s[5]=safe(playingFor(i));markShot(i);});
  jsonDraft=jsonBase=undefined;
}
function scriptPage(){
  const mode=modes.p, writing=mode==='Write';
  const field=(i,k)=>safe(draft[i][k]);
  const body=`<div class="paper"><strong>INT. ADE’S CAR — NIGHT</strong>
    ${shots.map((s,i)=>`<div class="paragraph">${btn(n(i+1),'select:'+i,i===shot?'chosenLine':'')}
      ${field(i,0)}${i===2?'':`<div class="speech"><strong>${s[2].toUpperCase()}</strong>${field(i,1)}</div>`}</div>`).join('')}</div>`;
  const changes=draft.flatMap((pair,i)=>pair.flatMap((v,k)=>v===original[i][k?3:4]?[]:[`<p><b>Shot ${n(i+1)}</b></p><del>${safe(original[i][k?3:4])}</del><p>${safe(v)||'Empty'}</p>`]));
  const side=section(mode==='Compare'?'Changes':mode==='Source'?'Source notes':'Shot '+n(shot+1),
    mode==='Compare'?(changes.join('')||'<p>No edits in this example.</p>')+btn('Restore screenplay','restoreScript','outline'):
    mode==='Source'?`<p>Na Love or Juju · Novel</p><p>Scene note · She uses the fleck of pepper as an excuse to move closer. Keep Ade’s reaction small.</p><small>Illustrative note. No novel text loaded.</small>`:
    `${panel(shot)}<b>${shots[shot][1]}</b><p>${safe(playingFor(shot))}</p>${btn('Open Direction '+chev,'t','link')}${btn('Ask Arke for a rewrite','rewrite','link')}<p class="hint">Open Read to inspect coverage. Edit in the current rich editor.</p>`);
  return modeBar(['Write','Read','Source','Compare'],`<small id="saved">Local draft · ${changes.length} edits</small>`)+areas(writing?studioFrame('p'):body,side);
}
function stopSamples(){
  if(previewPlayer){previewPlayer.pause();previewPlayer.removeAttribute('src');}
  previewPlayer=null;soundQueue=[];
  document.querySelectorAll('.audible').forEach(el=>el.classList.remove('audible'));
  if($('#audioState')) $('#audioState').textContent='Offline voices';
}
function playSamples(ids){
  stopSamples();
  soundQueue=ids.slice();
  const advance=()=>{
    if(!soundQueue.length){stopSamples();return;}
    const id=soundQueue.shift();
    const player=previewPlayer=new Audio(soundFiles[id]);
    document.querySelectorAll('[data-sample]').forEach(el=>el.classList.toggle('audible',el.dataset.sample===String(id)));
    const status=$('#audioState');
    if(status)status.textContent='Playing · '+(id===0||id===3?'Ade':'Ife');
    player.onended=()=>{if(previewPlayer===player)advance();};
    player.playbackRate=Number($('#rate')?.value||1);
    player.play().catch(()=>{if(status&&previewPlayer===player)status.textContent='Audio unavailable';});
  };
  advance();
}
const wave=(id)=>`<span class="peaks" aria-hidden="true">${peaks[id].map(h=>`<i style="height:${h}%"></i>`).join('')}</span>`;
const sampleButton=(id,label='Play')=>btn('▶ '+label,'play:'+id,'outline');
const liveId=i=>i===1&&changed?2:i;
function performancePage(){
  const top=modeBar(['Lines','Conversation','Voices'],`<div class="mini">${primary('Play scene','play:all')}${btn('Stop','stop','outline')}</div>`);
  const row=i=>{
    const s=shots[i],id=liveId(i),stale=draft[i][1]!==original[i][3];
    return `<article class="reading" data-sample="${id}"><div class="person">${pic(photos[i===1?1:3])}
      <div><b>${s[2]}</b><p>“${safe(draft[i][1])}”</p></div><small>${stale?'Words changed':i===1&&changed?'Review timing':'Kept'} · ${lengths[id]}s</small></div>
      <div class="wave">${sampleButton(id,stale?'Prior read':'Play')}${wave(id)}</div>
      <div class="mini">${btn('Generate','generate:'+i,'outline')}${btn('Record','record:'+i)}${btn('Import','import:'+i)}${btn('Direction','direct:'+i)}${i===1?btn('Compare','compareReads','outline'):''}</div></article>`;
  };
  const solo=group([['Open voice & lines','actor:1','outline'],['Ade only','play:ade','outline'],['Ife only','play:ife','outline']]);
  const side=section('Table read',`<p>Three lines · two speakers</p>${solo}
    <label>Playback speed <select id="rate"><option>1</option><option>0.8</option><option>1.25</option></select></label>
    ${btn('Prepare missing lines','batch','link')}${btn('Compare Ife’s readings','compareReads','link')}
    <p id="audioState" role="status">Offline voices</p><small>Windows demo recordings. Editing the script keeps the original audio available for comparison.</small>`);
  if(actorOpen&&modes.q==='Lines')return group([['Ife','actor:1','outline'],['Ade','actor:0','outline'],['Listen & compare','audition','primary']])+studioFrame('q');
  if(modes.q==='Lines')return top+areas([0,1,3].map(row).join(''),side);
  if(modes.q==='Voices')return top+`<div class="split">${[3,1].map(i=>`<div class="block">${pic(photos[i])}<h2>${shots[i][2]}</h2><p>Assigned voice · ElevenLabs v4 example</p>${sampleButton(i,'Demo voice')} ${btn('Voice & permissions','permissions','outline')}</div>`).join('')}</div>`;
  return top+areas(`<h2>Conversation</h2><p>Three lines on the 16-second scene clock</p>${clockRows(true)}
    <div class="mini">${[0,1,3].map(i=>sampleButton(liveId(i),'Line '+(i===3?3:i+1))).join('')}</div>`,side);
}
function syncVoice(){
  direction.lines[keys[1]].sec=lengths[liveId(1)];
  prior=null;
}
function compareReads(){
  modal('Ife · “Let me.”',`<p>Listen to each example before choosing.</p>${[1,2].map(id=>`<div data-sample="${id}" class="reading"><b>${id===1?'Casual · 1.2s':'Hesitant · 1.8s'}</b><div class="wave">${sampleButton(id)}${wave(id)}</div>${btn('Keep this read',id===1?'keepOriginal':'keepAlternate','outline')}</div>`).join('')}<small>Local samples · No voice provider contacted.</small>`,btn('Stop','stop','outline'));
}

// This frame hosts the actual client in a disposable test store. The surrounding scene
// navigation, HTML report and JSON review are proposals. No image imitates a live Stage.
let actorOpen, stages, panelsPromise,preview=false;
function studioFrame(view){
  const label={p:'Novel editor · Film blocks',q:'Character · Voice and lines',r:preview==='shot'?'Shot · Fields':'Shot · Stage',s:preview?'Scene · Preview':'Scene · Storyboard',t:'Scene · Arke Score'}[view];
  const names={p:'Screenplay',q:'Performances',r:preview==='shot'?'Shot':'Blocking',s:preview?'Preview':'Storyboard',t:'Direction'};
  return `<div class="native" data-native="${view}">
    <div class="nativeHead"><span><b>Studio · ${names[view]}</b><small>${label} · Local example</small></span>
    ${view==='t'?'<span class="switch">'+btn('Normal','normal','on')+btn('HTML','report')+btn('JSON','u')+'</span>':''}
    ${btn('Expand','expand','outline')}</div>
    <iframe title="${names[view]} in Studio" allow="microphone 'none'; camera 'none'" id="studio"></iframe>
    <small id="clientStatus" role="status">No connected services. Keep draft changes before leaving the tool.</small></div>`;
}
async function panels(){
  const sheet=new Image();sheet.src=window.sheetData;await sheet.decode();
  const canvas=document.createElement('canvas');canvas.width=sheet.width/2;canvas.height=sheet.height/2;
  return shots.map((_,i)=>{
    canvas.getContext('2d').drawImage(sheet,-(i%2)*canvas.width,-Math.floor(i/2)*canvas.height);
    return canvas.toDataURL('image/jpeg',.92);
  });
}
async function mountClient(){
  const frame=$('#studio');
  if(!frame)return;
  const view=frame.parentNode.dataset.native;
  if(!window.studioDocument){
    frame.outerHTML='<p>Build the client preview with node design-system/film-journey-299.mjs or open the portable review. The existing Studio component is required.</p>';
    return;
  }
  const images=await (panelsPromise??=panels());
  if(!frame.isConnected)return;
  const blocks=draft.flatMap(([action,line],i)=>[
    {id:i===2?keys[i]:'blk_act_0'+i,i,kind:'action',text:action},
    ...(i===2?[]:[{id:keys[i],i,kind:'dialogue',text:line,speaker:i===1?'ife':'ade'}])
  ]);
  const notice=value=>{if(frame.isConnected)$('#clientStatus').textContent=value;};
  window.studioReview={
    view,preview,selected:shot,images,blocks,stages:copy(stages),score:copy(direction),
    faces:window.actorImages,audio:soundFiles.map((_,i)=>window.voiceData[liveId(i)]),
    durations:shots.map((_,i)=>lengths[liveId(i)]),stale:shots.map((_,i)=>draft[i][1]!==original[i][3]),
    dark:document.documentElement.classList.contains('dark'),
    shots:original.map((s,i)=>({name:s[1],action:draft[i][0],sec:[4,4,3,5][i],camera:s[6]})),
    onShot:i=>{if(frame.isConnected&&i>=0)shot=i;},
    onText:(i,k,value)=>{if(frame.isConnected){editCopy(i,k,value);$('#saved').textContent='Local draft · See Compare';}},
    closeActor:()=>{actorOpen=false;draw();},
    onKeep:(i,value)=>{
      stages[i]=copy(value);dirtyLayouts.add(i);markShot(i);notice('Layout kept for shot '+n(i+1)+' in this review');
    },
    onScore:value=>{
      const base=jsonBase, pending=jsonDraft;
      prior=null;setDirection(value);jsonDraft=pending;jsonBase=base;
      notice('Arke Score updated in this review · Check HTML and JSON');
    },notice
  };
  preview=false;
  frame.srcdoc=window.studioDocument;
}
function blockPage(){
  return studioFrame('r')+group([['Scene & Plan','s','outline'],['Direction','t','outline']]);
}
function boardPage(){
  return studioFrame('s')+'<div class="section"><h2>Continue with a shot</h2></div>'+focusStrip()+
    group([['Block out','r','outline'],['Direction','t','outline']]);
}
function clockRows(audio=false){
  const bars=(name,items,cls)=>`<div class="lane"><span>${name}</span><div>${items.map(([x,w,label,i])=>`<button data-do="${audio?'play:'+liveId(i):'select:'+i}" style="left:${x*6.25}%;width:${w*6.25}%" data-number="${n(i+1)}" class="${cls}" title="${label}" aria-label="${label}">${label}</button>`).join('')}</div></div>`;
  return `<div class="clock"><div class="ruler">${[0,4,8,12,16].map(v=>'<small>'+n(v)+'s</small>').join('')}</div>
    ${audio?'':bars('Picture',[[0,4,'01 · Two-shot',0],[4,4,'02 · Ife',1],[8,3,'03 · Touch',2],[11,5,'04 · Ade',3]],'pictureBar')}
    ${bars('Ade',[[1,1.1,'01',0],[12.6,1.4,'03',3]],'adeBar')}
    ${bars('Ife',[[5,changed?1.8:1.2,'02',1]],'ifeBar')}
    ${audio?'':bars('Eyes',[[2,4,'Hold',0],[7,2,'Glance',1],[11,4,'Return',3]],'pictureBar')}
    </div>`;
}
let report=false;
function directionViews(){
  return '<div class="tools"><h2>Direction</h2><div class="switch" aria-label="Direction view">'+
    [['Normal','normal'],['HTML','report'],['JSON','u']].map(([label,key])=>btn(label,key,key===(page==='u'?'u':report?'report':'normal')?'on':'')).join('')+'</div></div>';
}
function reportPage(){
  return `<article class="sheet"><header><small>NA LOVE OR JUJU · EPISODE 1 · SCENE 05</small>
    <h2>Suya at Midnight</h2><p>INT. ADE’S CAR — NIGHT · 16 seconds · 2 takes</p>
    <p>${safe(direction.goingIn)}</p><p>${safe(direction.beats?.[0]?.intent??'')}</p>${btn('Print report','print','outline')}</header>
    ${shots.map((s,i)=>`<section>${panel(i)}<div>
    <small>TAKE ${1+Math.floor(i/2)} · SHOT ${n(i+1)} · ${s[0]}</small>
    <h2>${s[1]}</h2><p>${safe(draft[i][0])}</p>
    ${i===2?'<strong>Silent beat</strong>':'<strong>'+s[2]+' · “'+safe(draft[i][1])+'”</strong> <small>'+lengths[liveId(i)]+'s</small>'}
    <p><b>Playing</b> ${safe(playingFor(i))}</p>${['body','eyes','listener'].map(k=>direction.lines[keys[i]]?.[k]?'<p><b>'+k+'</b> '+safe(direction.lines[keys[i]][k])+'</p>':'').join('')}<p><b>Camera</b> ${s[6]}</p>
    ${chosen.has(i)||changed&&i<2?'<b>Needs review</b>':''}
    ${btn('Direct shot '+n(i+1),'direct:'+i,'link')}</div></section>`).join('')}
    <footer>Sound · Night ambience throughout. Paper rustles at 00:08. No music.</footer></article>`;
}
function directionPage(){
  return directionViews()+(page==='u'?jsonPage():report?reportPage():directPage());
}
function directPage(){
  return '<div class="mini">'+['Read','Direct','Sound'].map(k=>btn(k,'subview:'+k,'outline')).join('')+'</div>'+studioFrame('t')+group([['Shot '+n(shot+1)+' · Stage','r','outline'],['Take '+(shot<2?1:2),'take'+(shot<2?0:1),'outline']]);
}
function navigationPage(){
  return `<div class="section"><h2>Continue with shot ${n(shot+1)}</h2><small>Episode 1 · Scene 05</small></div>${focusStrip()}
  <div class="destinations">${[['p','Screenplay','Write · Read · Source · Compare'],['q','Performances','Lines · Conversation · Voices'],['r','Blocking','Plan · Stage · Camera · Playblast'],['s','Storyboard','Grid · List · Flow'],['t','Direction','Normal · HTML · JSON'],['previewScene','Preview','Open Studio’s scene player'],['shotPage','Shot','Fields · Direction · Stage'],['g','Animatic','Scene or episode review'],['h','Takes','Plan · Generate · Review'],['cut','Cut','Episode and scene ranges']].map(([id,name,parts])=>btn(`<span><b>${name}</b><small>${parts}</small></span>${chev}`,id,'outline')).join('')}</div>`;
}

let prior, candidate, dirtyLayouts;
const pretty=value=>JSON.stringify(value,null,2);
function jsonPage(){
  const editable=modes.u==='Authored', k=Math.floor(shot/2);
  const resolved={scene:'05',goingIn:direction.goingIn,beats:direction.beats,shots:shots.map((s,i)=>({id:i+1,time:s[0],camera:s[6],action:draft[i][0],words:draft[i][1],...direction.lines[keys[i]]}))};
  const request={example:true,take:k+1,prompt:new DOMParser().parseFromString(promptFor(k),'text/html').body.textContent,references:['Board '+(2*k+1),'Board '+(2*k+2),'Car','Ade','Ife'],voiceGuides:k?['Ade']:['Ade','Ife']};
  const initial=editable?jsonDraft??pretty(direction):pretty(modes.u==='Resolved'?resolved:request);
  const controls=editable?group([['Validate & compare','validate','primary'],['Try sample change','tryEdit','outline'],['Reset draft','clearJson','outline'],['Export JSON','saveJson','outline'],...(prior?[['Undo apply','undoJson','outline']]:[])]):'';
  return modeBar(['Authored','Resolved','Request'],'<small>Arke Score · JSON</small>')+
    areas('<textarea id="jsonText" aria-label="Arke Score JSON" spellcheck="false" '+(editable?'':'readonly')+'>'+safe(initial)+'</textarea>',
      section('Arke Score',editable?'<p>Edit or paste the authored JSON. This example supports goingIn and playing for four existing blocks.</p>'+controls+'<p id="jsonError" role="alert"></p>':
      '<p>Read only · '+(modes.u==='Resolved'?'Scene timing, picture and line direction.':'Take '+(k+1)+' · Illustrative request. Credentials and media omitted.')+'</p>'));
}
function validate(){
  const error=msg=>{$('#jsonError').textContent=msg;};
  if(jsonBase!==undefined&&jsonBase!==pretty(direction))return error('Direction changed. Copy your work and reset the draft to compare against the latest version.');
  let next;
  try{next=JSON.parse($('#jsonText').value);}catch(e){return error(e.message);}
  const exact=(obj,names)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===names.length&&names.every(name=>Object.hasOwn(obj,name));
  const note=s=>typeof s==='string'&&s.trim()&&s.length<=2000;
  if(!exact(next,Object.keys(direction))||Object.keys(direction).some(k=>!['goingIn','lines'].includes(k)&&pretty(next[k])!==pretty(direction[k]))||!note(next.goingIn)||!exact(next.lines,Object.keys(direction.lines))||Object.keys(direction.lines).some(k=>!keys.includes(k)&&pretty(next.lines[k])!==pretty(direction.lines[k])))return error('Keep all blocks and timing intact. Only goingIn and four playing notes can change in this example.');
  const changes=[];
  const compare=(label,before,after)=>{if(before!==after)changes.push('<b>'+label+'</b><p><del>'+safe(before)+'</del></p><p>'+safe(after)+'</p>');};
  compare('Whole scene',direction.goingIn,next.goingIn);
  for(const [i,key] of keys.entries()){
    if(!exact(next.lines[key],Object.keys(direction.lines[key]))||Object.keys(direction.lines[key]).some(k=>k!=='playing'&&pretty(next.lines[key][k])!==pretty(direction.lines[key][k]))||!note(next.lines[key].playing))return error(key+' allows a playing note of 1–2000 characters. Keep the other fields unchanged.');
    compare('Shot '+n(i+1)+' · Take '+(1+Math.floor(i/2)),playingFor(i),next.lines[key].playing);
  }
  if(!changes.length)return error('Valid · No changes');

  candidate=next;
  modal('Review changes',changes.join('')+'<small>Review affected shots before generation. Kept media stays available.</small>',primary('Apply to Direction','applyJson'));
}
function editCopy(i,k,value){
  draft[i][k]=value;shots[i][k?3:4]=safe(value);markShot(i);
}
document.addEventListener('input',e=>{
  const el=e.target;
  if(el.id==='jsonText'){jsonBase??=pretty(direction);jsonDraft=el.value;$('#jsonError').textContent='';}

});
function studioAction(key){
  const [op,arg]=key.split(':'), i=Number(arg);
  const handoffs={
    record:['Record a performance','Choose a microphone, record, play back and keep or discard a reading. This example uses no microphone.'],
    import:['Import a reading','Choose a file, check usage rights and attach it to this line. No file is imported here.'],
    batch:['Prepare missing lines','Review the missing lines, voice assignments, consent and total price before starting a batch.'],
    permissions:['Voice & permissions','Select or design the voice. Check permission for synthesis and for sharing each guide with a video provider separately.'],
    rewrite:['Ask Arke for a rewrite','Give instructions for the selected passage. Review suggested edits in Compare before applying.'],
  };
  if(handoffs[op]){
    const [title,body]=handoffs[op];
    modal(title,'<p>'+body+'</p><small>Illustrated handoff · Design only</small>');return true;
  }
  switch(op){
    case 'mode':modes[page==='c'?'t':page]=arg;break;
    case 'select':shot=i;break;
    case 'play':playSamples(({all:[0,liveId(1),3],ade:[0,3],ife:[liveId(1)]})[arg]||[i]);return true;
    case 'stop':stopSamples();return true;
    case 'compareReads':compareReads();return true;
    case 'generate':
      modal('Generate · '+shots[i][2],'<p>“'+safe(draft[i][1])+'”</p><p>'+safe(playingFor(i))+'</p><p>ElevenLabs v4 · Check voice rights and estimate before sending.</p><small>Simulation · $0 spent. The sample uses the original words.</small>',primary('Try generation',i===1?'compareReads':'demo:'+i));return true;
    case 'demo':modal('Sample ready','<p>Original words · Demo reading</p>',sampleButton(i));return true;
    case 'keepAlternate':case 'keepOriginal':changed=op==='keepAlternate';syncVoice();finished=false;page=changed?'l':'q';break;
    case 'print':window.print();return true;
    case 'normal':report=false;page='t';break;
    case 'report':report=true;page='t';break;
    case 'direct':report=false;modes.t='Direct';shot=i;page='t';break;
    case 'restoreScript':original.forEach((s,j)=>{editCopy(j,0,s[4]);editCopy(j,1,s[3]);});break;
    case 'fields':modal('Shot '+n(shot+1)+' · '+shots[shot][1],'<p>'+shots[shot][6]+'</p><p>'+shots[shot][4]+'</p><small>Example fields · Full shot inspector in Studio</small>',group([['Direction','t','outline'],['Stage','r','outline']]));return true;
    case 'subview':{
      const frame=$('#studio').contentDocument;
      const controls=[...frame.querySelectorAll('[aria-label="Score view"] button')];
      const target=controls.find(el=>el.textContent===arg);
      if(target)target.click();
      else $('#clientStatus').textContent='Open Score in the scene to use this view. Sound needs a scene on the Cut.';
      return true;
    }
    case 'expand':{
      const node=$('.native');const large=node.classList.toggle('expanded');
      node.querySelector('[data-do="expand"]').textContent=large?'Collapse':'Expand';return true;
    }
    case 'actor':actorOpen=true;shot=i;modes.q='Lines';break;
    case 'shotPage':preview='shot';page='r';break;
    case 'previewScene':preview=true;page='s';break;
    case 'audition':actorOpen=false;break;
    case 'tryEdit':{
      const next=copy(direction);next.lines[keys[shot]].playing='Wait a beat. Keep it almost private.';
      jsonBase=pretty(direction);jsonDraft=pretty(next);break;
    }
    case 'clearJson':jsonDraft=jsonBase=undefined;break;
    case 'validate':validate();return true;
    case 'applyJson':if(candidate&&jsonBase===pretty(direction)){prior=copy(direction);setDirection(candidate);candidate=null;report=false;page='t';modes.t='Direct';}break;
    case 'undoJson':setDirection(prior);prior=null;break;
    case 'saveJson':{
      const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([pretty(direction)],{type:'application/json'}));
      a.download='Suya-at-Midnight.arke-score.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);return true;
    }
    default:return false;
  }
  draw();return true;
}
