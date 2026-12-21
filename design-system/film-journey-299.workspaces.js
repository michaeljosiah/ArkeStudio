// Turn 299p–v. UI fixtures only. All edits live in the current review example.
const additions = [
  ['Screenplay editor','Edit an action or a line on the page. Use the novel editor in a film block. Compare a draft with the original. The sample stays in this tab.'],
  ['Performances','Open the existing character dialog, then Listen & compare. Open Generate for Ife and compare the two offline readings. This is a local recording sample, never a provider submission.'],
  ['Blocking','Use the existing Stage. Try the camera and inspector. Plan remains available on the scene. Network operations are disconnected.'],
  ['Storyboard tools','Switch between grid, list and Flow. Choose a shot and inspect its drawing, camera or blockout.'],
  ['Direction','Switch between Read, Direct, Sound and the printable Sheet. Change how a line is played. All four show the same Arke Score.'],
  ['Scene navigation','Pick a shot and move between workspaces. Use the breadcrumbs to return to Episode 1, then open scene 05 again.'],
  ['Off its cue','Take 1 keeps its sound and spoke a line six frames early. Compare the approved pause with the new one. Confirm it, or keep the approved timing and retake.'],
  ['Script findings','Two findings sit at their blocks, each with a repair. Leave one standing and the scene still goes on.'],
  ['Repeated set-up','Three arrivals at one gate share a camera set-up and one take. See where each lands in the scene.'],
  ['Camera from a blockout','Shot 01 has a blockout on file. Take 1 sends it as the camera. Its people are plain blocks. Nothing is sent.']
];
const soundFiles = ['assets/film-journey-299-ade1.wav','assets/film-journey-299-ife1.wav','assets/film-journey-299-ife2.wav','assets/film-journey-299-ade2.wav'];
const lengths=[1.1,1.2,1.8,1.4];
const safe = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
let baseline;
const keys=['blk_ade_01','blk_ife_01','blk_touch','blk_ade_02'];
const copy = value => JSON.parse(JSON.stringify(value));
let original, draft, modes, direction, chosen, previewPlayer, soundQueue;
const playingFor = i => direction.lines?.[keys[i]]?.playing??'';
function resetStudio(){
  original ??= copy(shots);
  shots.splice(0,4,...copy(original));
  modes={p:'Write',q:'Lines',r:'Stage',s:'List',t:'Direct'};
  draft=original.map(s=>[s[4],s[3]]);
  direction={goingIn:'Ife notices a fleck of pepper on Ade’s lip.',
    beats:[{id:'bt_pepper',name:'The last fleck of pepper',from:'blk_act_00',intent:'Let an ordinary gesture linger a moment too long.'}],
    lines:Object.fromEntries(original.flatMap((s,i)=>[
      ...(i===2?[]:[['blk_act_0'+i,{sec:[1,1,0,1.6][i]}]]),
      [keys[i],{playing:s[5],sec:i===2?3:lengths[i]}]
    ]))};
  baseline=copy(direction);
  chosen=new Set();
  dirtyLayouts=new Set();report=false;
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
    ${view==='t'||view==='s'&&!preview?'':`<div class="nativeHead"><span><b>Studio · ${names[view]}</b><small>${label} · Local example</small></span>
    ${btn('Expand','expand','outline')}</div>`}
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
    view,preview,selected:shot,scoreView:modes.t,boardView:modes.s,images,blocks,stages:copy(stages),score:copy(direction),
    faces:window.actorImages,audio:soundFiles.map((_,i)=>window.voiceData[liveId(i)]),
    durations:shots.map((_,i)=>lengths[liveId(i)]),stale:shots.map((_,i)=>draft[i][1]!==original[i][3]),
    dark:document.documentElement.classList.contains('dark'),
    shots:original.map((s,i)=>({name:s[1],action:draft[i][0],sec:[4,4,3,5][i],camera:s[6]})),
    onShot:i=>{if(frame.isConnected&&i>=0)shot=i;},
    // The Studio screen has no Flow at phone width. The scene page's switch offers what the screen inside it offers.
    onFlow:offered=>{
      if(!frame.isConnected)return;
      const flow=document.querySelector('[data-do="board:Flow"]');
      if(flow)flow.hidden=!offered;
      if(!offered&&modes.s==='Flow'){modes.s='List';document.querySelectorAll('[aria-label="Storyboard view"] button').forEach(el=>el.classList.toggle('on',el.textContent.trim()==='List'));}
    },
    onText:(i,k,value)=>{if(frame.isConnected){editCopy(i,k,value);$('#saved').textContent='Local draft · See Compare';}},
    closeActor:()=>{actorOpen=false;draw();},
    onKeep:(i,value)=>{
      stages[i]=copy(value);dirtyLayouts.add(i);markShot(i);notice('Layout kept for shot '+n(i+1)+' in this review');
    },
    onScore:value=>{
      setDirection(value);
      notice('Arke Score updated in this review');
    },notice
  };
  preview=false;
  frame.srcdoc=window.studioDocument;
}
function blockPage(){
  return studioFrame('r')+group([['Scene & Plan','s','outline'],['Direction','t','outline']]);
}
// Storyboard's layouts and Flow on one switch, as Direction's views are (R-46).
function boardViews(){
  return '<div class="tools"><h2>Storyboard</h2><div class="switch" aria-label="Storyboard view">'+
    ['Grid','List','Flow'].map(label=>btn(label,'board:'+label,label===modes.s?'on':'')).join('')+'</div></div>';
}
function boardPage(){
  return (preview?'':boardViews())+studioFrame('s')+'<div class="section"><h2>Continue with a shot</h2></div>'+focusStrip()+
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
// One switch under the scene's one tab bar (R-46): the Score's three views and its printable Sheet.
function directionViews(){
  const on=report?'Sheet':modes.t;
  return '<div class="tools"><h2>Direction</h2><div class="switch" aria-label="Direction view">'+
    ['Read','Direct','Sound','Sheet'].map(label=>btn(label,label==='Sheet'?'report':'subview:'+label,label===on?'on':'')).join('')+'</div></div>';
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
  return directionViews()+(report?reportPage():directPage());
}
function directPage(){
  return studioFrame('t')+group([['Shot '+n(shot+1)+' · Stage','r','outline'],['Take '+(shot<2?1:2),'take'+(shot<2?0:1),'outline']]);
}
function navigationPage(){
  return `<div class="section"><h2>Continue with shot ${n(shot+1)}</h2><small>Episode 1 · Scene 05</small></div>${focusStrip()}
  <div class="destinations">${[['p','Screenplay','Write · Read · Source · Compare'],['q','Performances','Lines · Conversation · Voices'],['r','Blocking','Plan · Stage · Camera · Playblast'],['s','Storyboard','Grid · List · Flow'],['t','Direction','Read · Direct · Sound · Sheet'],['previewScene','Preview','Open Studio’s scene player'],['shotPage','Shot','Fields · Direction · Stage'],['g','Animatic','Scene or episode review'],['h','Takes','Plan · Generate · Review'],['cut','Cut','Episode and scene ranges']].map(([id,name,parts])=>btn(`<span><b>${name}</b><small>${parts}</small></span>${chev}`,id,'outline')).join('')}</div>`;
}

let dirtyLayouts;
const pretty=value=>JSON.stringify(value,null,2);
function editCopy(i,k,value){
  draft[i][k]=value;shots[i][k?3:4]=safe(value);markShot(i);
}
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
      modes.t=arg;
      // Leaving the Sheet redraws the tab, and the Studio view opens on this one.
      if(report){report=false;break;}
      const controls=[...$('#studio').contentDocument.querySelectorAll('[aria-label="Score view"] button')];
      const target=controls.find(el=>el.textContent===arg);
      if(target)target.click();
      else $('#clientStatus').textContent='Sound needs a scene on the Cut.';
      document.querySelectorAll('[aria-label="Direction view"] button').forEach(el=>el.classList.toggle('on',el.textContent.trim()===arg));
      return true;
    }
    case 'board':{
      const inside=$('#studio').contentDocument, pick=(selector,text)=>[...inside.querySelectorAll(selector)].find(el=>el.textContent.trim()===text);
      if(arg==='Flow'&&!pick('.fy-sw__tab','Flow'))return true;
      modes.s=arg;
      if(arg==='Flow')pick('.fy-sw__tab','Flow').click();
      else{pick('.fy-sw__tab','Storyboard')?.click();setTimeout(()=>pick('[aria-label="Storyboard layout"] button',arg)?.click(),0);}
      document.querySelectorAll('[aria-label="Storyboard view"] button').forEach(el=>el.classList.toggle('on',el.textContent.trim()===arg));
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
    default:return false;
  }
  draw();return true;
}
