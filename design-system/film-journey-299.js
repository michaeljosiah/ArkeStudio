// Turn 299. All decisions, prices, dialogue and counts are illustrative, in memory only.
const $ = selector => document.querySelector(selector);
const stages = ['Screenplay','Performances','Storyboard','Animatic','Score','Generate','Edit & Mix'];
const scenes = [
  ['Before the date','assets/cut-scenes-293-home.jpg',8,0,2,1],
  ['Ofada for Two','assets/film-player-298-wide.jpg',14,4,4,2],
  ['Suya at Midnight','assets/arke-score-292-c.jpg',10,2,4,2]
];
const faces = ['assets/arke-score-292-e.jpg','assets/arke-score-292-f.jpg'];
// Each entry is a separate moment in the same film. The review controls sit outside the app.
const examples = [
  ['The first edit',3,'$1.84','Would you watch the film now or check one scene first? Pick Suya at Midnight below, then return to the whole film.'],
  ['A changed reading',1,'$2.06','Ife has a new reading after the first edit was approved. Only scene 3 needs attention. Inspect the changed line, then select the Animatic and Score rows.'],
  ['Review the Score',4,'$2.06','Two Scores have been reviewed. Check where the next job goes and what it would cost. Opening the review never starts a job.'],
  ['Footage returns',5,'$3.86','The first three takes are in the Cut. Compare the returned take in scene 3 before replacing any drawings.'],
  ['Submission interrupted',5,'$4.46','The last job may have been charged. Its outcome must be checked before a retry. The amount shown as spent includes settled charges only.'],
  ['Final review',6,'$5.06','All five takes have been accepted. The original dialogue stays on the Cut. The final decision is separate from publishing.'],
  ['A new film',0,'$0.00','The script has been drafted. There are no approved pictures or performances yet. A reference still identifies the scene.'],
  ['An existing cut',0,'$3.86','An older production keeps its hand edit. Preview what would carry over or keep the current workflow.']
];
const glyphs = {
  done:'<path d="m5 12 4 4 10-10"/>',current:'<circle cx="12" cy="12" r="5" fill="currentColor" stroke="none"/>',
  changed:'<path d="M12 6v7m0 4v.1"/>',arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>',
  play:'<path fill="currentColor" d="m7 5 11 7-11 7z"/>',back:'<path d="m14 6-6 6 6 6"/>',
  spend:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18m-14 5h3"/>',
  down:'<path d="m6 9 6 6 6-6"/>',chev:'<path d="m9 6 6 6-6 6"/>'
};
const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${glyphs[name]||''}</svg>`;
const labels = ['Whole film',...scenes.map(([name],i)=>`${i+1} · ${name}`)];
const options = (list,index) => list.map((item,i)=>`<option value="${i}" ${i===index?'selected':''}>${item}</option>`).join('');
const pair = n => String(n).padStart(2,'0');
let moment = 0, scope = 0, selected = 3;
const total = col => scope ? scenes[scope-1][col] : scenes.reduce((n,s)=>n+s[col],0);
const local = () => scope===1 || scope===2;
const current = () => {
  if (moment===1 && local()) return 4;
  if (moment===2 && scope===1) return 5;
  if (moment===3 && local()) return 6;
  if (moment===4 && local()) return 6;
  return examples[moment][1];
};
function state(i) {
  const count = [scope?1:3,total(3),total(4),scope?1:3,total(5),total(5),1][i];
  const unit = ['scene','line','picture','scene','Score','take','cut'][i];
  let kind = i<current()?'done':i===current()?'current':'later';
  let note = ['Approved','Kept','Approved','Approved','Reviewed','Accepted','Reviewed'][i];
  if (moment===1 && i===2) kind='done';
  if (i===1 && !count) return ['done','Silent scene'];
  if (kind==='later') note = ['Draft','To record','To draw','Waiting','To plan','Waiting','Waiting'][i];
  if (kind==='current') note = ['Draft','Review','Review','Ready to watch','Review','Ready','Review cut'][i];
  if (moment===7) return ['later',['Existing script','Check links','Existing frames','No baseline','Not planned',scope?'Check takes':'3 kept takes','Hand edit'][i]];
  if (moment===1 && !local() && [1,3,4].includes(i)) return ['changed',i===1?'1 new read':i===3?'Timing changed':'1 affected'];
  if (moment===2 && i===4 && ![1,3].includes(scope)) return [kind,scope===2?'1 of 2 reviewed':'2 of 5 reviewed'];
  if (moment===1 && local() && i===4) return ['current','Ready to plan'];
  if (moment===3 && i===5 && !local()) return ['current',scope?'1 to review':'3 of 5 accepted'];
  if (moment===4 && i===5 && !local()) return ['changed','Check job'];
  if (kind==='done') return [kind, i===3?'Approved':count+' '+unit+(count===1?'':'s')+' · '+note.toLowerCase()];
  return [kind,note];
}
function detail(i) {
  const [kind,note] = state(i);
  const area = scope ? scenes[scope-1][0] : 'the whole film';
  const time = '0:'+pair(total(2));
  if(moment===7) return ['Keep your existing edit','Preview which shots, audio and decisions can carry over. Nothing changes when you open this production.','Preview adoption','Original Cut · 3 accepted takes','Your existing film'];
  if(i===0) return [kind==='done'?'Read the approved script':'Review the screenplay',
    scope===1?'In the quiet of his room, Ade checks his phone. This scene has no spoken lines.':'Read the words and action alongside the shots that cover them. Check who is speaking and who is listening.',
    kind==='done'?'Read screenplay':'Review script',total(4)+' shots · '+total(3)+' spoken lines','Screenplay'];
  if(i===1 && !total(3)) return ['A moment of silence','Ade is alone. The room and his phone carry this scene. No voice recording is needed.','View scene','No spoken lines','Performances'];
  if(i===1 && kind==='changed') return ['Ife takes a little longer','“Let me.” Her new reading runs 0.6 seconds longer. Check the pause before Ade answers.','Compare readings','Scene 3 · Line 1 · 1.2s → 1.8s','One performance changed'];
  if(i===1) return ['Listen to the performances','Audition each line with the lines around it. Keep a reading or redirect the speaker without changing the other voices.','Open performances',total(3)+' lines · Ade and Ife','Performances'];
  if(i===2) return ['Check the coverage','Look at framing, eyelines and continuity from shot to shot. Keep a still or ask for a new drawing.','Open storyboard',total(4)+' pictures · '+area,'Storyboard'];
  if(i===3 && kind==='changed') return ['Check the pause','Ife’s reading crosses the cut to Ade. Compare it with the approved edit. The other two scenes keep their timing.','Review timing','Scene 3 · 0.6s longer','Review needed'];
  if(i===3) return [kind==='later'?'The first edit':kind==='done'?'Revisit the approved edit':scope?'Watch this scene':'Watch the first edit',
    kind==='later'?'Keep the readings and choose the shot pictures to prepare a timed preview.':
    scope===3?'Stay on Ife as she reaches across, or cut to Ade as he hears her? Watch the pause before he replies.':
    scope===1?'Check how long to hold on Ade before the date begins. This scene plays with room tone alone.':
    scope===2?'Listen to the pause between questions. Watch when the picture cuts from Ade to Ife.':
    'Watch the storyboard with Ade and Ife’s voices and the music. Check the pacing before you pay for video.',
    kind==='later'?'See what’s missing':'Watch animatic',time+' · '+total(4)+' shots · '+(scope===1?'Room tone':'Temp music'),'Animatic'];
  if(i===4 && moment===1 && local()) return ['Plan this scene','The new reading belongs to another scene. The timing here is still approved.','Open Score',total(5)+' planned · '+area,'Score'];
  if(i===4 && kind==='changed') return ['One Score needs review','The last cut in scene 3 depends on Ife’s new timing. Review the changed edit before approving the take.','See affected take','Scene 3 · Take 4','Score on hold'];
  if(i===4) return [kind==='later'?'Plan the takes':kind==='done'?'Revisit the Scores':'Review the next Score',
    kind==='later'?'Approve the covered edit before authorizing a video request. You can explore the proposed grouping now.':
    'Check the prompt, pictures, voice guides and price for this take. You decide separately whether to send it.',
    kind==='later'?'See plan':'Open Score',kind==='later'?total(5)+' suggested takes':kind==='done'?total(5)+' reviewed':(scope===3?'Take 4':'Take 3')+' · Happy Wan · Est. $0.60','Score'];
  if(i===5 && kind==='changed') return ['Check the last submission','The connection dropped after sending take 5. Check whether the provider accepted it before spending again.','Check job','1 pending charge · up to $0.60','Status unknown'];
  if(i===5 && moment===3 && !local()) return ['A take is ready','Compare Ade’s reaction with the approved cut. The drawings stay in place until you accept the footage.','Review take','Scene 3 · Take 4 · 2 shots','Footage returned'];
  if(i===5) return [kind==='done'?'Review the footage':'Generation plan',
    kind==='later'?'No request has been sent for the remaining takes. Review each Score and its price first.':'Open the take history to compare candidates, inspect the request or revisit your decision.',
    kind==='later'?'See prerequisites':'View takes',total(5)+' takes · '+area,'Generate'];
  return [kind==='current'?'Review the cut':'Open the working edit',kind==='current'?'Check lips against the original voices, listen for doubled dialogue and review the music tail before export.':'Your edit is available throughout production. As footage arrives, it replaces the drawings in place.','Open Cut',time+' · '+total(4)+' shots','Edit & Mix'];
}
function sceneNote(i){
  if(moment===7) return 'Existing edit';
  if(moment===6) return 'Draft';
  if(moment===1) return i===2?'New reading':'Approved';
  if(moment===2) return ['Score reviewed','1 Score left','2 Scores left'][i];
  if(moment===3 || moment===4) return i<2?'Footage accepted':moment===3?'Take ready':'Check job';
  return moment===5?'Ready to review':'Ready to watch';
}
function draw() {
  const [title,body,action,meta,heading] = detail(selected);
  const film = !scope;
  const featured = scope || (moment===2 && selected===4 ? 2 : 3);
  const hero = selected===1 && featured===3 ? faces[1] : (moment===3 && selected===5 && featured===3 ? faces[0] : scenes[featured-1][1]);
  const changed = state(selected)[0]==='changed';
  const charges = examples[moment][2];
  $('#journey').dataset.screenLabel = '299'+String.fromCharCode(97+moment)+' '+examples[moment][0];
  $('#journey').innerHTML = `
    <header><h1>Overview</h1>
    <div class="scope"><select aria-label="Film or scene">${options(labels,scope)}</select>${icon('down')}</div>
    <button class="spend" data-act="spend">${icon('spend')} ${charges} spent ${icon('chev')}</button></header>
    <div class="columns">
      <section class="steps" aria-label="Production stages">
        <div class="caption"><h2>Production</h2><span>${moment===7?'Existing film':moment===6?'Draft':pair(total(2))+'s · '+total(4)+' shots'}</span></div>
        ${stages.map((name,i)=>{const [kind,note]=state(i);return `<button class="row ${kind}" data-stage="${i}" aria-pressed="${selected===i}">
        <span class="status">${icon(kind)}</span><b>${name}</b><small>${note}</small>${icon('chev')}</button>`}).join('')}
      </section>
      <article class="focus">
        <div class="still"><img src="${hero}" alt="${scope===1?'Ade at home':hero===faces[1]?'Ife looking towards Ade':hero===faces[0]?'Ade’s reaction':'Ade and Ife together'}"><span>${moment===5?'Cut still':'Scene reference'} · ${scenes[featured-1][0]}</span></div>
        <div class="copy"><div class="eyebrow ${changed?'attention':''}">${heading}</div>
        <h2>${title}</h2><p>${body}</p>
        <div class="actions"><button class="primary" data-act="detail">${action.startsWith('Watch')?icon('play'):''}${action}${action.startsWith('Watch')?'':icon('arrow')}</button><span>${meta}</span></div>
        </div>
      </article>
    </div>
    <div class="caption lower"><h2>Scenes</h2>${film?'<span>3 scenes</span>':'<button data-act="all">'+icon('back')+' Whole film</button>'}</div>
    <div class="scenes">${scenes.map(([name,img,sec],i)=>`<button class="scene" aria-pressed="${scope===i+1}" data-scene="${i+1}"><img src="${img}" alt=""><span><small>0${i+1} &nbsp;·&nbsp; 0:${pair(sec)}</small><b>${name}</b><small>${sceneNote(i)}</small></span></button>`).join('')}</div>`;
  $('#example').value=moment;
  $('#prev').disabled=moment===0;
  $('#next').disabled=moment===examples.length-1;
  $('#journey select').onchange=e=>choose(+e.target.value);
}
function choose(value) {
  scope=value;
  selected=current();
  draw();
  $('#journey select').focus({preventScroll:true});
}
function showExample(value) {
  moment=value;
  scope=0;
  selected=current();
  location.hash='299'+String.fromCharCode(97+moment);
  draw();
  $('.fy-prodwrap').scrollTop=0;
}
const dialog=$('dialog');
function panel(mode) {
  const [title,,action] = detail(selected);
  const guide = mode==='guide';
  const spend = mode==='spend';
  const change = moment===1 && !local() && [1,3,4].includes(selected);
  const handoffs=[
    'Screenplay opens at the first unreviewed block. The script and its coverage are reviewed together.',
    'Performances opens at the selected line with its alternatives and the lines around it.',
    'Storyboard opens with one reviewable picture for each shot in this selection.',
    'The Cut opens with the storyboard and selected performances at the beginning of this range. The player and timing tools are outside this review.',
    'The take page shows the precise request and quote. Nothing leaves the device from Overview.',
    'The take review compares footage with the approved drawing at the same point in the Cut.',
    'The Cut opens at this range with the kept performances on their own lanes. Export remains a separate decision.'
  ];
  let text=handoffs[selected];
  if(state(selected)[0]==='later') text='You can open this workspace early. The next decision is in '+stages[current()]+'. Paid video waits for an approved edit and a reviewed request.';
  if(selected===1 && scope===1) text='This scene has no dialogue. Open it to review the silent action in context.';
  if(moment===4 && selected===5 && !local()) text='Activity checks for an existing provider job. A retry is unavailable while the outcome is uncertain. No new job is sent.';
  if(moment===7) text='Three selected takes and the hand edit stay in place. Two voice clips need source links. No approval is inferred. Adoption would save a restore point first.';
  const spent=examples[moment][2];
  const video = [0,0,0,1.80,2.40,3,0,1.80][moment];
  const amount = n=>'$'+n.toFixed(2);
  const costs = [['Voices & pictures',amount(+spent.slice(1)-video)],['Video settled',amount(video)],['Spent on this film',spent]];
  if(moment===4) costs.push(['Awaiting confirmation','Up to $0.60']);
  if(moment===2) costs.push(['Next take · estimate','$0.60']);
  dialog.innerHTML=`<div class="eyebrow">Turn 299 · ${guide?'Design review':spend?'Illustrative costs':'Prototype destination'}</div>
    <h2 id="detail-title">${guide?'Follow Ade and Ife':spend?'Film spend':moment===7?'Adoption preview':action}</h2>
    ${guide?`<p>Try a production stage or scene, then use the arrows below the app to step through eight examples. Only Overview is interactive.</p>
      <div class="tip"><b>${examples[moment][0]}</b><p>${examples[moment][3]}</p></div>
      <p>The stills identify scenes. All decisions, dialogue and prices are examples. No requests are sent or saved.</p>`:
      spend?`<p>Whole production · all three scenes</p>${costs.map(([k,v])=>'<div class="line">'+k+'<b>'+v+'</b></div>').join('')}<p>Estimates and unsettled charges are separate from settled spend.</p>`:
      change?`<p>Scene 3 · Suya at Midnight</p><div class="tip"><b>Ife &nbsp; “Let me.”</b><p>Kept · 1.2s &nbsp; → &nbsp; New · 1.8s</p></div><p>Review the reading, the cut to Ade and take 4. The first two scenes, the drawings and Ade’s performance stay unchanged.</p>`:
      `<p>${labels[scope]} · ${title}</p><p>${text}</p>`}
    <div class="actions"><button class="primary" data-close>${moment===7 && !guide && !spend?'Keep existing edit':'Back to overview'}</button>
    ${change && selected===1 && !guide && !spend?'<button data-timing>See affected timing →</button>':''}</div>`;
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();
  const timing=dialog.querySelector('[data-timing]');
  if(timing) timing.onclick=()=>{dialog.close();selected=3;draw();};
  dialog.showModal();
}
$('#example').innerHTML=options(examples.map(([title],i)=>'299'+String.fromCharCode(97+i)+' · '+title),0);
$('#example').onchange=e=>showExample(+e.target.value);
$('#prev').onclick=()=>showExample(moment-1);
$('#next').onclick=()=>showExample(moment+1);
$('#guide').onclick=()=>panel('guide');
$('#theme').onclick=e=>{e.target.textContent=document.documentElement.classList.toggle('dark')?'Light':'Dark';};
$('#journey').onclick=e=>{
  const button=e.target.closest('button');
  if (!button) return;
  const {act,stage,scene}=button.dataset;
  if(act==='all') choose(0);
  else if(act) panel(act);
  else if(scene) choose(+scene);
  else if(stage!==undefined) {
    selected=+stage;
    draw();
    $('[data-stage="'+stage+'"]').focus({preventScroll:true});
    if(innerWidth<=820) $('.focus').scrollIntoView({block:'nearest'});
  }
};
const initial=()=>/^#299[a-h]$/.test(location.hash)?location.hash.charCodeAt(4)-97:0;
window.onhashchange=()=>{if(moment!==initial())showExample(initial());};
showExample(initial());
