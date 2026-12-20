// Turn 299p–v. UI fixtures only. All edits live in the current review example.
const additions = [
  ['Screenplay editor','Edit an action or a line on the page. Type / to find direction and writing tools. Compare a draft with the original. The sample stays in this tab.'],
  ['Performances','Play the scene or a line. Open Generate for Ife and compare the two offline readings. This is a local recording sample, never a provider submission.'],
  ['Blocking','Move the camera, try a layout and keep or discard it. Switch between plan and stage. The small spatial model illustrates the controls of the existing Stage.'],
  ['Storyboard tools','Switch between grid, list and Flow. Choose a shot and inspect its drawing, camera or blockout.'],
  ['Direction','Switch between Normal, a printable HTML report and JSON. Change how a line is played. Read, Direct and Sound use the same Arke Score.'],
  ['Arke Score JSON','Change a playing note or try the sample change. Validate it, compare the affected fields and apply. Resolved data and the outgoing request are read-only.'],
  ['Scene navigation','Pick a shot and move between workspaces. Use the breadcrumbs to return to Episode 1, then open scene 05 again.']
];
const soundFiles = ['assets/film-journey-299-ade1.wav','assets/film-journey-299-ife1.wav','assets/film-journey-299-ife2.wav','assets/film-journey-299-ade2.wav'];
const lengths=[1.1,1.2,1.8,1.4];
const safe = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const keys=['blk_ade_01','blk_ife_01','blk_touch','blk_ade_02'];
const copy = value => JSON.parse(JSON.stringify(value));
let original, draft, modes, direction, jsonDraft, jsonBase, chosen, previewPlayer, soundQueue, stage, camera, playTimer;
const playingFor = i => direction.lines[keys[i]].playing;
function resetStudio(){
  original ??= copy(shots);
  shots.splice(0,4,...copy(original));
  modes={p:'Write',q:'Lines',r:'Stage',s:'Grid',t:'Direct',u:'Authored'};
  draft=original.map(s=>[s[4],s[3]]);
  direction={goingIn:'Ife notices a fleck of pepper on Ade’s lip.',lines:Object.fromEntries(original.map((s,i)=>[keys[i],{playing:s[5]}]))};
  chosen=new Set();
  jsonBase=jsonDraft=undefined;
  layouts=shots.map(()=>({angle:22,reach:42,lens:45}));dirtyLayouts=new Set();prior=candidate=null;report=false;
  stage=layouts[1];layoutDrafts=copy(layouts);
  camera=layoutDrafts[1];
}
const modeBar=(list,action='')=>`<div class="tools"><div class="switch">${list.map(label=>btn(label,'mode:'+label,modes[page==='c'?'t':page]===label?'on':'')).join('')}</div>${action}</div>`;
const group=(list)=>`<div class="actions">${list.map(([name,key,style])=>btn(name,key,style)).join('')}</div>`;
const focusStrip=()=>`<div class="filmstrip">${shots.map(([time,label],i)=>btn(panel(i)+`<span><b>${n(i+1)} · ${label}</b><small>${time}</small></span>`,'select:'+i,i===shot?'highlight':'')).join('')}</div>`;
const section=(title,body)=>`<aside class="side"><h2>${title}</h2>${body}</aside>`;
const areas=(content,side)=>`<div class="areas"><div>${content}</div>${side}</div>`;
const issueNote=()=>chosen.size?`<div class="notice">Draft changes · Review ${Array.from(chosen).sort().map(i=>'shot '+n(i+1)).join(', ')} before using this edit.</div>`:'';
function markShot(i){
  const before=original[i];
  if(dirtyLayouts.has(i)||draft[i][0]!==before[4]||draft[i][1]!==before[3]||playingFor(i)!==before[5]||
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
  const field=(i,k)=>writing?`<div class="paperText" contenteditable="plaintext-only" role="textbox" aria-label="${k?'Dialogue':'Action'} for shot ${i+1}" data-copy="${i}:${k}">${safe(draft[i][k])}</div>`:safe(draft[i][k]);
  const body=`<div class="paper"><strong>INT. ADE’S CAR — NIGHT</strong>
    ${shots.map((s,i)=>`<div class="paragraph">${btn(n(i+1),'select:'+i,i===shot?'chosenLine':'')}
      ${field(i,0)}${i===2?'':`<div class="speech"><strong>${s[2].toUpperCase()}</strong>${field(i,1)}</div>`}</div>`).join('')}</div>`;
  const changes=draft.flatMap((pair,i)=>pair.flatMap((v,k)=>v===original[i][k?3:4]?[]:[`<p><b>Shot ${n(i+1)}</b></p><del>${safe(original[i][k?3:4])}</del><p>${safe(v)||'Empty'}</p>`]));
  const side=section(mode==='Compare'?'Changes':mode==='Source'?'Source notes':'Shot '+n(shot+1),
    mode==='Compare'?(changes.join('')||'<p>No edits in this example.</p>')+btn('Restore screenplay','restoreScript','outline'):
    mode==='Source'?`<p>Na Love or Juju · Novel</p><p>Scene note · She uses the fleck of pepper as an excuse to move closer. Keep Ade’s reaction small.</p><small>Illustrative note. No novel text loaded.</small>`:
    `${panel(shot)}<b>${shots[shot][1]}</b><p>${safe(playingFor(shot))}</p>${btn('Open Direction '+chev,'t','link')}${btn('Ask Arke for a rewrite','rewrite','link')}<p class="hint">Choose a number to inspect coverage. Type / for writing tools.</p>`);
  return modeBar(['Write','Read','Source','Compare'],`<small id="saved">Local draft · ${changes.length} edits</small>`)+areas(body,side);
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
  const solo=group([['Ade only','play:ade','outline'],['Ife only','play:ife','outline']]);
  const side=section('Table read',`<p>Three lines · two speakers</p>${solo}
    <label>Playback speed <select id="rate"><option>1</option><option>0.8</option><option>1.25</option></select></label>
    ${btn('Prepare missing lines','batch','link')}${btn('Compare Ife’s readings','compareReads','link')}
    <p id="audioState" role="status">Offline voices</p><small>Windows demo recordings. Editing the script keeps the original audio available for comparison.</small>`);
  if(modes.q==='Lines')return top+areas([0,1,3].map(row).join(''),side);
  if(modes.q==='Voices')return top+`<div class="split">${[3,1].map(i=>`<div class="block">${pic(photos[i])}<h2>${shots[i][2]}</h2><p>Assigned voice · ElevenLabs v4 example</p>${sampleButton(i,'Demo voice')} ${btn('Voice & permissions','permissions','outline')}</div>`).join('')}</div>`;
  return top+areas(`<h2>Conversation</h2><p>Three lines on the 16-second scene clock</p>${clockRows(true)}
    <div class="mini">${[0,1,3].map(i=>sampleButton(liveId(i),'Line '+(i===3?3:i+1))).join('')}</div>`,side);
}
function compareReads(){
  modal('Ife · “Let me.”',`<p>Listen to each example before choosing.</p>${[1,2].map(id=>`<div data-sample="${id}" class="reading"><b>${id===1?'Casual · 1.2s':'Hesitant · 1.8s'}</b><div class="wave">${sampleButton(id)}${wave(id)}</div>${btn('Keep this read',id===1?'keepOriginal':'keepAlternate','outline')}</div>`).join('')}<small>Local samples · No voice provider contacted.</small>`,btn('Stop','stop','outline'));
}

// A small projected model shows the relationship between the plan, the Stage and one camera.
// The real Stage owns its rig, playblast files and render calls.
function model(plan=false){
  const a=camera.angle*Math.PI/180, c=Math.cos(a),s=Math.sin(a), scale=plan?95:camera.lens*3;
  const proj=([x,y,z])=>{
    const rx=plan?x:c*x-s*y, depth=plan?y:s*x+c*y;
    return [320+rx*scale,plan?176-depth*scale:244-depth*scale*.48-z*scale*.88];
  };
  const pts=p=>proj(p).join(',');
  let art='';
  const poly=(points,color,opacity=1)=>art+=`<polygon points="${points.map(pts).join(' ')}" fill="${color}" opacity="${opacity}"/>`;
  const path=(p,q,color,w,dash='')=>art+=`<line x1="${proj(p)[0]}" y1="${proj(p)[1]}" x2="${proj(q)[0]}" y2="${proj(q)[1]}" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-dasharray="${dash}"/>`;
  const dot=(p,r,col)=>art+=`<circle cx="${proj(p)[0]}" cy="${proj(p)[1]}" r="${r}" fill="${col}"/>`;
  const box=(x,y,z,w,d,h,colors)=>{
    const bottom=[[x-w,y-d,z],[x+w,y-d,z],[x+w,y+d,z],[x-w,y+d,z]],top=bottom.map(([u,v])=>[u,v,z+h]);
    const l=a>0?0:1, r=l===0?3:2;
    poly([bottom[l],bottom[r],top[r],top[l]],colors[0]);
    poly([bottom[0],bottom[1],top[1],top[0]],colors[1]);poly(top,colors[2]);
  };
  for(let i=-12;i<=12;i++){
    path([-6,i*.5,0],[6,i*.5,0],'#343a40',1);
    path([i*.5,-6,0],[i*.5,6,0],'#343a40',1);
  }
  const seat=['#414953','#535c67','#67717a'];
  box(0,0,-.07,1.31,.91,.08,seat);
  box(0,.79,0,1.25,.08,.63,seat);
  for(const x of [-.63,.63]){
    box(x,.5,.2,.37,.11,.75,seat);box(x,.5,.95,.19,.09,.22,seat);box(x,0,.11,.37,.43,.2,seat);
  }
  const reach=camera.reach/100;
  for(const sign of a>0?[1,-1]:[-1,1]){
    const isIfe=sign<0, x=sign*.63, lean=isIfe?reach*.32:0, col=isIfe?'#dcb88f':'#9ec5dd';
    const hip=[x,.09,.47],neck=[x+lean,.04,1.03],head=[x+lean,.015,1.21];
    for(const d of [-1,1]){
      const knee=[x+.13*d,-.51,.44];
      path(hip,knee,col,scale*.14);path(knee,[x+.13*d,-.65,.08],col,scale*.12);
    }
    path(hip,neck,col,scale*.34);
    path([neck[0]-.19,.04,.94],[neck[0]+.19,.04,.94],col,scale*.15);
    for(const d of [-1,1]){
      const moving=isIfe&&d===1, shoulder=[x+lean+d*.19,0,.95];
      const elbow=[x+d*.23+(moving?reach*.46:0),-.21,.62+(moving?reach*.17:0)];
      const wrist=moving?[x+.16+reach*.97,-.27+reach*.12,.48+reach*.66]:[x+d*.13,-.42,.53];
      path(shoulder,elbow,col,scale*.105);path(elbow,wrist,col,scale*.09);dot(wrist,scale*.06,col);
    }
    dot(head,scale*.15,col);dot([head[0]-sign*.115,-.062,1.2],scale*.036,'#414550');
    art+=`<text x="${proj(head)[0]}" y="${proj(head)[1]-scale*.18-8}" text-anchor="middle" fill="${col}">${isIfe?'Ife':'Ade'}</text>`;
  }
  box(0,-.79,0,1.24,.09,.38,seat);
  if(plan){
    const eye=[-1.47*s,-1.47*c,0];
    for(const side of [-1,1])path(eye,[side*.99,.44,0],'#f1ce68',1.6,'6 5');
    dot(eye,7,'#f1ce68');
  }
  return `<svg viewBox="0 0 640 360" role="img" aria-label="Parked car blockout. Ife on the left and Ade on the right.">${art}</svg>`;
}
function blockPage(){
  const controls=[['angle','Camera angle',-36,36,'°'],['lens','Lens',32,50,'mm'],['reach','Ife’s reach',0,100,'%']];
  const handoff = `<div class="mini">${btn('Quick layout','layout','outline')}${btn('Ask Arke to block','blockAsk','outline')}${btn('Export','blockExport','outline')}</div>`;
  return modeBar(['Plan','Stage','Camera','Playblast'],btn('Shot '+n(shot+1)+' · Direction '+chev,'t'))+
    areas(`<div class="model"><div><span>Parked car · ${modes.r}</span><span>Shot ${n(shot+1)}</span></div><div id="viewport">${model(modes.r==='Plan')}</div></div>
      <div class="section">${btn('▶ Preview move','previewMove','outline')}<small>Illustrative rig · 2 seconds</small></div>${handoff}`,
      section('Blocking',`<p>Frame the glance over the dashboard. Keep Ife on the left.</p>
      ${controls.map(([key,name,min,max,unit])=>`<label class="slider">${name}<output id="value-${key}">${camera[key]}${unit}</output><input type="range" data-camera="${key}" aria-label="${name}" min="${min}" max="${max}" value="${camera[key]}" data-unit="${unit}"></label>`).join('')}
      <small id="stageNote">${JSON.stringify(camera)===JSON.stringify(stage)?'Kept layout':'Uncommitted layout'}</small>
      ${group([['Keep','keepLayout','primary'],['Discard','discardLayout','outline']])}
      ${btn('Plate & references '+chev,'plate','link')}${btn('Render options '+chev,'blockExport','link')}`));
}
function paintStage(){
  if(!$('#viewport'))return;
  $('#viewport').innerHTML=model(modes.r==='Plan');
  for(const slider of document.querySelectorAll('[data-camera]')){
    const key=slider.dataset.camera;
    slider.value=camera[key];
    $('#value-'+key).textContent=Math.round(camera[key])+slider.dataset.unit;
  }
  $('#stageNote').textContent=JSON.stringify(stage)===JSON.stringify(camera)?'Kept layout':'Uncommitted layout';
}
function boardPage(){
  const list=modes.s==='List',flow=modes.s==='Flow';
  return modeBar(['Grid','List','Flow'],btn('Frame tools '+chev,'frameTools','outline'))+
    `<div class="sequence ${list?'asList':flow?'asFlow':''}">${shots.map((s,i)=>btn(panel(i)+`<div><small>Shot ${n(i+1)} · ${s[0]}</small>
    <b>${s[1]}</b>${list?'<p>'+safe(draft[i][0])+'</p>':''}</div>`,'select:'+i,i===shot?'highlight':'')).join('')}</div>
    <div class="section boardFoot"><div><b>Shot ${n(shot+1)} · ${shots[shot][1]}</b><p>${safe(draft[shot][0])}</p></div>
    ${group([['Shot fields','fields','outline'],['Block out','r','outline'],['Direction','t','primary']])}</div>`;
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
    <p>${safe(direction.goingIn)}</p>${btn('Print report','print','outline')}</header>
    ${shots.map((s,i)=>`<section>${panel(i)}<div>
    <small>TAKE ${1+Math.floor(i/2)} · SHOT ${n(i+1)} · ${s[0]}</small>
    <h2>${s[1]}</h2><p>${safe(draft[i][0])}</p>
    ${i===2?'<strong>Silent beat</strong>':'<strong>'+s[2]+' · “'+safe(draft[i][1])+'”</strong> <small>'+lengths[liveId(i)]+'s</small>'}
    <p><b>Playing</b> ${safe(playingFor(i))}</p><p><b>Camera</b> ${s[6]}</p>
    ${chosen.has(i)||changed&&i<2?'<b>Needs review</b>':''}
    ${btn('Direct shot '+n(i+1),'direct:'+i,'link')}</div></section>`).join('')}
    <footer>Sound · Night ambience throughout. Paper rustles at 00:08. No music.</footer></article>`;
}
function directionPage(){
  return directionViews()+(page==='u'?jsonPage():report?reportPage():directPage());
}
function directPage(){
  const s=shots[shot];
  const bar=modeBar(['Read','Direct','Sound'],'<small>Arke Score</small>');
  if(modes.t==='Read')return bar+'<p>'+safe(direction.goingIn)+'</p>'+score();
  if(modes.t==='Sound')return bar+areas(`<h2>Scene sound · 00:00–00:16</h2>${clockRows(true)}
    ${line('Night ambience','00:00–00:16') }${line('Paper rustle','00:08') }${line('Music','None')}
    <div class="mini">${btn('▶ Play lines','play:all','outline')}${btn('Stop','stop','outline')}</div>`,
    section('Spot & mix',`<p>Keep the original voices. Place the rustle as Ife leans across.</p>${['Spot cues','Dub scene','Separate & lay on Cut','Check sync'].map(k=>btn(k+chev,'soundTools','link')).join('')}`));
  return bar+`<div class="section"><h2>The last fleck of pepper</h2><small>Arke Score · Beat 1 of 1</small></div>${focusStrip()}`+
    areas(`${clockRows()}<div class="mini">${btn('Continuity locks','locks','outline')}${btn('Shot Direction','fields','outline')}${btn('Checks & retakes','checks','outline')}</div>`,
    section('Shot '+n(shot+1)+' · '+s[1],`<p>${shot===2?'Silent action':s[2]+' · “'+safe(draft[shot][1])+'”'}</p>
    <label>Playing<textarea id="playing" maxlength="2000" rows="3">${safe(playingFor(shot))}</textarea></label>
    <div class="mini">${btn('Apply note','applyNote','primary')}${btn('Take '+(shot<2?1:2)+chev,'take'+(shot<2?0:1),'outline')}</div>`));
}
function navigationPage(){
  return `<div class="section"><h2>Continue with shot ${n(shot+1)}</h2><small>Episode 1 · Scene 05</small></div>${focusStrip()}
  <div class="destinations">${[['p','Screenplay','Write · Read · Source · Compare'],['q','Performances','Lines · Conversation · Voices'],['r','Blocking','Plan · Stage · Camera · Playblast'],['s','Storyboard','Grid · List · Flow'],['t','Direction','Normal · HTML · JSON'],['g','Animatic','Scene or episode review'],['h','Takes','Plan · Generate · Review'],['cut','Cut','Episode and scene ranges']].map(([id,name,parts])=>btn(`<span><b>${name}</b><small>${parts}</small></span>${chev}`,id,'outline')).join('')}</div>`;
}

let prior, candidate, layouts, layoutDrafts, dirtyLayouts;
const pretty=value=>JSON.stringify(value,null,2);
function jsonPage(){
  const editable=modes.u==='Authored', k=Math.floor(shot/2);
  const resolved={scene:'05',shots:shots.map((s,i)=>({id:i+1,time:s[0],camera:s[6],action:draft[i][0],words:draft[i][1],...direction.lines[keys[i]]}))};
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
  let next;
  try{next=JSON.parse($('#jsonText').value);}catch(e){return error(e.message);}
  const exact=(obj,names)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===names.length&&names.every(name=>Object.hasOwn(obj,name));
  const note=s=>typeof s==='string'&&s.trim()&&s.length<=2000;
  if(!exact(next,['goingIn','lines'])||!note(next.goingIn)||!exact(next.lines,keys))return error('Expected goingIn and the four original block IDs in lines. Notes must be 1–2000 characters.');
  const changes=[];
  const compare=(label,before,after)=>{if(before!==after)changes.push('<b>'+label+'</b><p><del>'+safe(before)+'</del></p><p>'+safe(after)+'</p>');};
  compare('Whole scene',direction.goingIn,next.goingIn);
  for(const [i,key] of keys.entries()){
    if(!exact(next.lines[key],['playing'])||!note(next.lines[key].playing))return error(key+' needs only playing, a note of 1–2000 characters.');
    compare('Shot '+n(i+1)+' · Take '+(1+Math.floor(i/2)),playingFor(i),next.lines[key].playing);
  }
  if(!changes.length)return error('Valid · No changes');
  if(jsonBase!==pretty(direction))return error('Direction changed. Copy your work and reset the draft to compare against the latest version.');
  candidate=next;
  modal('Review changes',changes.join('')+'<small>Review affected shots before generation. Kept media stays available.</small>',primary('Apply to Direction','applyJson'));
}
function editCopy(i,k,value){
  draft[i][k]=value;shots[i][k?3:4]=safe(value);markShot(i);
}
document.addEventListener('input',e=>{
  const el=e.target;
  if(el.dataset.copy){
    const [i,k]=el.dataset.copy.split(':').map(Number);
    editCopy(i,k,el.innerText);
    $('#saved').textContent='Draft in this tab · See Compare';
  }
  if(el.id==='jsonText'){jsonBase??=pretty(direction);jsonDraft=el.value;$('#jsonError').textContent='';}
  if(el.dataset.camera){clearInterval(playTimer);camera[el.dataset.camera]=+el.value;paintStage();}
});
document.addEventListener('keydown',e=>{
  if(e.key==='/'&&e.target.dataset.copy){
    e.preventDefault();shot=Number(e.target.dataset.copy[0]);
    modal('Screenplay tools','<p>Selected block · Shot '+n(shot+1)+'</p>',group([['Rewrite','rewrite','outline'],['Shot fields','fields','outline'],['Direction','t','outline'],['Compare','mode:Compare','outline']]));
  }
});
function studioAction(key){
  const [op,arg]=key.split(':'), i=Number(arg);
  const handoffs={
    record:['Record a performance','Choose a microphone, record, play back and keep or discard a reading. This example uses no microphone.'],
    import:['Import a reading','Choose a file, check usage rights and attach it to this line. No file is imported here.'],
    batch:['Prepare missing lines','Review the missing lines, voice assignments, consent and total price before starting a batch.'],
    permissions:['Voice & permissions','Select or design the voice. Check permission for synthesis and for sharing each guide with a video provider separately.'],
    rewrite:['Ask Arke for a rewrite','Give instructions for the selected passage. Review suggested edits in Compare before applying.'],
    plate:['Plate & references','Choose a background plate, place references and align the camera. Keep the plan editable.'],
    blockExport:['Stage output','Preview a playblast or a board animatic, export the layout or prepare a render. These actions stay in the full Stage.'],
    frameTools:['Frame tools','Create, draw, regenerate, replace or approve this frame. Keep earlier versions. Use the current blockout as a guide if needed.'],
    locks:['Continuity locks','Ife sits left. Ade sits right. Preserve wardrobe and dashboard light through both takes.'],
    checks:['Checks & retakes','Inspect timing, missing assets and continuity before requesting a retake. Keep the accepted version until replacement.'],
    soundTools:['Sound tools','Spot cues, separate stems, dub and check sync. Audition the mix before placing it on the Cut.']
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
    case 'keepAlternate':case 'keepOriginal':changed=op==='keepAlternate';finished=false;page=changed?'l':'q';break;
    case 'print':window.print();return true;
    case 'normal':report=false;page='t';break;
    case 'report':report=true;page='t';break;
    case 'direct':report=false;modes.t='Direct';shot=i;page='t';break;
    case 'restoreScript':original.forEach((s,j)=>{editCopy(j,0,s[4]);editCopy(j,1,s[3]);});break;
    case 'fields':modal('Shot '+n(shot+1)+' · '+shots[shot][1],'<p>'+shots[shot][6]+'</p><p>'+shots[shot][4]+'</p><small>Example fields · Full shot inspector in Studio</small>',group([['Direction','t','outline'],['Stage','r','outline']]));return true;
    case 'layout':Object.assign(camera,{angle:0,lens:42,reach:20});break;
    case 'blockAsk':modal('Proposed layout','<p>Turn the camera towards Ife. Bring her hand closer to Ade. Preview before keeping.</p><small>Prepared example · No model called</small>',primary('Preview layout','suggestion'));return true;
    case 'suggestion':Object.assign(camera,{angle:-27,lens:47,reach:88});break;
    case 'keepLayout':stage=layouts[shot]={...camera};
      if(camera.angle===22&&camera.lens===45&&camera.reach===42)dirtyLayouts.delete(shot);
      else dirtyLayouts.add(shot);
      markShot(shot);break;
    case 'discardLayout':Object.assign(camera,stage);break;
    case 'previewMove':{
      clearInterval(playTimer);const start=performance.now(),end=camera.reach;
      playTimer=setInterval(()=>{const t=Math.min(1,(performance.now()-start)/2000);camera.reach=end*(1-Math.cos(t*Math.PI))/2;paintStage();if(t===1)clearInterval(playTimer);},32);return true;
    }
    case 'applyNote':{
      const note=$('#playing').value.trim();if(!note){$('#playing').focus();return true;}
      const next=copy(direction);next.lines[keys[shot]].playing=note;prior=null;
      const old=jsonDraft,base=jsonBase;setDirection(next);jsonDraft=old;jsonBase=base;break;
    }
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
