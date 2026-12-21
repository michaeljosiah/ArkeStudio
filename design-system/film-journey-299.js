// All names, prices and editorial choices below are fixtures. No world or provider is connected.
const $ = selector => document.querySelector(selector);
const film = 'Na Love or Juju';
const boards = 'assets/film-journey-299-boards.png';
const photos = ['assets/arke-score-292-c.jpg','assets/arke-score-292-f.jpg','assets/arke-score-292-d.jpg','assets/arke-score-292-e.jpg'];
const scenes = [
  ['Prelude','1:20','assets/film-player-298-prelude.jpg','Finished','A silent opening. The score and room tone carry the scene.'],
  ['Before the date','2:15','assets/cut-scenes-293-home.jpg','Finished','Ade checks his phone before leaving.'],
  ['The journey','1:45','assets/cut-scenes-293-junction.jpg','Finished','A quiet drive through Lagos.'],
  ['Ofada for Two','3:30','assets/film-player-298-wide.jpg','Finished','Ade and Ife sit opposite each other.'],
  ['Suya at Midnight','0:16',photos[0],'Direction','Ife notices a fleck of pepper.'],
  ['The drive home','2:54','assets/cut-scenes-293-bridge.jpg','Storyboard','The bridge comes into view. Two pictures still need review.']
];
const shots = [
  ['00–04s','Two-shot','Ade','What is it?','Ade catches her looking. He holds her gaze.','Curious, almost amused. No smile yet.','Slow push in through the windscreen. Ife left, Ade right.'],
  ['04–08s','Close on Ife','Ife','Let me.','Ife raises her hand. She looks at his lip for a moment.','Casual, as if the gesture means nothing.','Hold her profile. Keep Ade just outside frame right.'],
  ['08–11s','Detail','Action','','She brushes the pepper from his lip and withdraws her hand.','A single light touch. Let the silence carry it.','Stay tight on the touch. Keep the light from the dashboard.'],
  ['11–16s','Close on Ade','Ade','Thank you.','His eyes follow her hand, then meet hers.','A beat of surprise before the words. Keep it small.','Stay on Ade for a second after he speaks.']
];
const examples = [
  ['Production','Eight episodes share one cast, look and budget. Open Episode 1 or inspect the production setup.'],
  ['Episode 1','Select Suya at Midnight. The other scenes keep their own progress. Episode review can include drawings and footage.'],
  ['Direction','Select any of the four drawings. Read the action, performance and camera together. Use the scene tabs to change tasks.'],
  ['Screenplay','Check what happens and who is speaking. Each block opens its shot in Direction.'],
  ['Performances','Choose Ife’s alternate reading to see what would change. Timing is illustrative. No audio files are loaded.'],
  ['Storyboard','Each shot has a separate composition. Select a panel to direct that shot in the Score.'],
  ['Animatic handoff','This is the entry point to the scene review. The player itself awaits a separate design. Try the example after approval.'],
  ['Scene takes','The approved edit has two planned jobs. Each shows where its shots land in the scene and opens its own Take Score.'],
  ['Take Score','Inspect the exact sample prompt, references, price and balance. Approve and generate is one decision. Try the returned, interrupted or short-balance example. Nothing is sent.'],
  ['Returned take','A take that passes its checks is already in the cut. Compare it with the drawing, then watch, retake or reject. Try a finding to see a take held out.'],
  ['Uncertain charge','Check the status of a missing response. A possible charge stays separate from settled spend.'],
  ['Changed reading','Only the first take uses Ife’s reading. Inspect the effect of the longer line, then keep or discard the change.'],
  ['Production setup','Review the episodic format, source story, eight-part plan and shared production choices.'],
  ['Existing edit','An existing edit stays intact until the director reviews the mapping and explicitly opts in.'],
  ['Episode review','Look at a later example where all six scenes are finished. Watch and export use the same episode range.']
];
examples.push(...additions);
const tabs = [['p','Screenplay'],['q','Performances'],['r','Blocking'],['s','Storyboard'],['t','Direction'],['g','Animatic'],['h','Takes']];
const sequence='abcdefghijklmnopqrstvwxyz';
const gates=['assets/film-journey-299-gate-1.jpg','assets/film-journey-299-gate-2.jpg','assets/film-journey-299-gate-3.jpg'];
// Shot 01's blockout as the Stage records it in this review: people are plain blocks, and the camera pushes in.
const blockoutFrame='assets/film-journey-299-blockout.jpg';
const n = i => String(i).padStart(2,'0');
const icon = d => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const arrow=icon('M4 12h16m-6-6 6 6-6 6');
const chev=icon('m9 6 6 6-6 6');
const check=icon('m5 12 4 4 10-10');
const pic=(url,alt='')=>`<img alt="${alt}" src="${url}">`;
const panel=i=>`<span class="sketch p${i}" role="img" aria-label="Shot ${i+1} · ${shots[i][1]}" style="background-image:url('${boards}')"></span>`;
const btn=(text,action,cls='')=>`<button class="${cls}" data-do="${action}">${text}</button>`;
const primary=(text,action)=>btn(text+' '+arrow,action,'primary');
const line=(left,right)=>`<div class="line"><span>${left}</span><b>${right}</b></div>`;
const dialog=$('dialog');
let page='a', shot=0, take=0, changed=false, approved=false, pending=false, finished=false, flagged=false, short=false, conformed=false, clip=false;
// In the 299z example take 1 sends shot 01's blockout as its camera. Its price and its inputs follow the take through
// every page and every confirmation, so no step quotes the request without the clip.
const withClip=id=>clip&&id===0;
const costOf=id=>withClip(id)?.92:.6, priceOf=id=>'$'+costOf(id).toFixed(2);
const kept=new Set(), settled=new Set(), left=new Set();
const isScene=()=> 'cdefghijklpqrstvwxz'.includes(page);
const active=()=>({i:'h',j:'h',k:'h',l:'q',c:'t',d:'p',e:'q',f:'s',w:'h',x:'p'}[page]||page);
const needsReview=i=>[...chosen].some(j=>Math.floor(j/2)===i);
const takeStatus=i=>pending&&i===take?'Check job':needsReview(i)?'Review changes':i===0&&changed?'Timing changed':kept.has(i)?'In the cut':!approved?'Draft':'Score ready';
const sceneStatus=()=>chosen.size?'Review changes':finished?'Finished':pending?'Check job':changed?'Reading changed':kept.size===2?'Ready to mix':kept.size?'1 take in the cut':approved?'Takes':'Direction';
const step=()=>pending?'k':changed?'l':approved?'h':'t';
// Where a take's shots sit in the scene (SPEC-069 R-22, R-28).
const spans=[[0,4],[4,4],[8,3],[11,5]];
const lands=list=>`<div class="lands" role="img" aria-label="Shots ${list.map(i=>n(i+1)).join(' and ')} in the scene">${spans.map(([x,w],i)=>`<i class="${list.includes(i)?'on':''}" style="left:${x*6.25}%;width:${w*6.25}%">${n(i+1)}</i>`).join('')}</div>`;
function rail() {
  const item=(label,id)=>btn(label,id,'fy-prodrail__item'+(page===id?' fy-prodrail__item--active':''));
  return `<div class="brand"><span>N</span><div><b>${film}</b><small>Episodic film · 8 episodes</small></div></div>
  ${item('Overview','a')}${item('Production setup','m')}${item('Cast & places','cast')}${item('Look & sound','look')}
  <div class="rule"></div><small class="railcap">Episodes</small>
  ${Array.from({length:8},(_,i)=>item('Episode '+n(i+1),i?'ep'+i:'b')+(i===0&&isScene()?btn('05 &nbsp; Suya at Midnight','c','sub'):'')).join('')}
  <div class="rule"></div>${item('Cut','cut')}${item('Spend','cost')}`;
}
function heading(title,meta,action=''){
  const crumbs = [btn(film,'a')];
  if(isScene()) crumbs.push(btn('Episode 1','b'));
  if('ijkz'.includes(page)) crumbs.push(btn('Suya at Midnight','h'));
  if(page!=='a') crumbs.push('<span>'+ (isScene()?('ijkz'.includes(page)?'Take '+(take+1):'Scene 5'):page==='m'?'Setup':page==='n'?'Existing edit':'Episode 1')+'</span>');
  return `<header><div class="trail">${crumbs.join(chev)}${btn('$'+(18.40+settled.size*.60).toFixed(2)+' spent','cost','money')}</div>
  <div class="head"><div><h1>${title}</h1><p>${meta}</p></div>${action}</div></header>`;
}
function overview(){
  const status=pending?'Check job':changed?'Review timing':finished?'Final review':'In production';
  return heading('Na Love or Juju <span>· The Film</span>','Episodic film &nbsp; / &nbsp; 8 episodes &nbsp; / &nbsp; 16:9',btn('Production setup '+chev,'m','outline'))+
  `<section class="hero">${pic(scenes[3][2],'Ade and Ife at the table')}
    <div><small>Continue directing &nbsp; / &nbsp; Episode 01</small><h2>Suya at Midnight</h2>
    <p>Scene 05 &nbsp; · &nbsp; 4 shots &nbsp; · &nbsp; ${sceneStatus()}</p>
    ${primary(pending?'Check job':changed?'Review changes':finished?'Review episode':'Open scene',finished?'o':step())}</div></section>
    <div class="section"><h2>Episodes</h2>${btn('Adaptation plan '+chev,'plan')}</div>
    <div class="episodes">${Array.from({length:8},(_,i)=>btn(`<b>Episode ${n(i+1)}</b>${chev}<small class="${i===0?'good':''}">${i===0?status:i===1?'Screenplay draft':'Outline approved'}</small>`,i?'ep'+i:'b','ep')).join('')}</div>
    <div class="section"><h2>Shared across episodes</h2></div><div class="shared">${['Cast & places','Look & sound','Continuity','Film spend'].map((s,i)=>btn(s+chev,['cast','look','continuity','cost'][i],'outline')).join('')}</div>`;
}
function episode(){
  return heading('Episode 1','6 scenes &nbsp; · &nbsp; 12:00 working cut &nbsp; · &nbsp; '+(finished?6:4)+' finished',primary(finished?'Review episode':'Watch rough cut','watch'))+
    `<div class="section"><h2>Scenes</h2>${btn('Episode screenplay '+chev,'script')}</div>
    <div class="sceneList">${scenes.map(([name,dur,image,status],i)=>btn(`
      <span class="number">${n(i+1)}</span>${pic(image)}<div><b>${name}</b><small>${dur}</small></div>
      <span class="tag ${i<4||finished?'good':''}">${finished?'Finished':i===4?sceneStatus():status}</span>${chev}`,i===4?step():'scene'+i,'scene'+(i===4&&!finished?' key':''))).join('')}</div>
    <div class="bottom">${btn('Continuity','continuity','outline')}${btn('Open episode Cut','cut','outline')}${btn('Export episode','export',finished?'primary':'outline')}</div>`;
}
function setup(){
  return heading('Production setup','Na Love or Juju · Shared across eight episodes',primary('Open Episode 1','b'))+
    `<div class="split"><div class="block"><small>Production brief</small><h2>Episodic film</h2>
    ${line('Adapt from','Na Love or Juju · Novel')}${line('Structure','8 episodes')}${line('Picture','16:9 · 24 fps')}${line('Dialogue','Nigerian English')}${line('Release','Weekly · proposed')}
    <p>Review one adaptation plan. Develop and finish each episode at its own pace.</p>${btn('Review all eight episodes '+chev,'plan','outline')}</div>
    <div class="block"><small>Production identity</small><h2>Cast, places and style</h2>
    <div class="duo">${pic(photos[3],'Ade')}${pic(photos[1],'Ife')}</div>
    ${btn('Ade & Ife · cast and references '+chev,'cast','link')}${btn('Look, voices and music '+chev,'look','link')}${btn('Continuity across episodes '+chev,'continuity','link')}</div></div>
    <div class="bottom">${btn('Already have an edit? Preview adoption '+chev,'n')}</div>`;
}
function scene(){
  return heading('Suya at Midnight','Scene 05 &nbsp; · &nbsp; 0:16 &nbsp; · &nbsp; 4 shots &nbsp; · &nbsp; 2 takes',btn('Scene tools '+chev,'v','outline'))+
    `<nav class="tabs" aria-label="Direct this scene">${tabs.map(([id,label])=>btn(label,id,id===active()?'selected':'')).join('')}</nav>
    ${issueNote()}${changed&&page!=='l'?btn('Ife’s reading changed · Check the cut and take 1 '+chev,'l','alert'):''}
    ${pending?btn('Take '+(take+1)+' · Check the submission before retrying '+chev,'k','alert'):''}
    ${({p:scriptPage,q:performancePage,r:blockPage,s:boardPage,t:directionPage,v:navigationPage,c:directionPage,d:script,e:voices,f:storyboard,g:animatic,h:takes,l:change,w:conform,x:findings})[page]()}
    <div class="bottom">${btn('← Ofada for Two','scene3')}${btn('Scene in Cut','cut')}${btn('The drive home →','scene5')}</div>`;
}
function score(){
  const [time,camera,actor,words,body,playing,lens]=shots[shot];
  return `<div class="section"><h2>The last fleck of pepper</h2><small>Parked car · Night</small></div>
    <div class="score"><div>${panel(shot)}
    <div class="strip">${shots.map((s,i)=>btn(panel(i)+'<small>'+n(i+1)+' · '+s[0]+'</small>','shot'+i,i===shot?'chosen':'')).join('')}</div></div>
    <div class="direction"><small>Shot ${n(shot+1)} &nbsp; / &nbsp; ${time}</small>
    <h2>${camera}</h2>${words?`<div class="quote"><small>${actor} · ${shot===1&&changed?'New reading':'Kept'}</small><q>${words}</q></div>`:''}
    <p>${body}</p><b>Playing</b><p>${playing}</p><b>Camera</b><p>${lens}</p>
    ${primary('Open take '+(shot<2?1:2),'take'+(shot<2?0:1))}</div></div>`;
}
function script(){
  return `<div class="section"><h2>INT. ADE’S CAR · NIGHT</h2><small>Screenplay approved</small></div>
    <div class="script">${shots.map(([time,camera,actor,words,body],i)=>btn(`<span class="number">${n(i+1)}</span><div><p>${body}</p>${words?'<b>'+actor+'</b> &nbsp; “'+words+'”':''}</div>${chev}`,'shot'+i,'blockrow')).join('')}</div>
    <div class="section"><small>Each block opens its direction in Direction.</small>${primary('Performances','e')}</div>`;
}
function voices(){
  return `<div class="section"><h2>Performances</h2><small>Reading comparison · sample timings</small></div>
  ${[0,1,3].map(i=>`<div class="voice">${pic(i===1?photos[1]:photos[3])}<div><b>${shots[i][2]}</b><p>“${shots[i][3]}”</p></div>
  <small>${i===1&&changed?'1.8s · Review':['1.1s','1.2s','','1.4s'][i]+' · Kept'}</small>
  ${i===1?btn('Compare reads','l','outline'):btn('Direction '+chev,'shot'+i)}</div>`).join('')}
  <div class="section"><p>Bring Ife’s reply in quietly. Leave room for Ade to react.</p>${primary('Storyboard','f')}</div>`;
}
function change(){
  return `<div class="section"><h2>Ife · “Let me.”</h2><small>${changed?'Timing review needed':'Compare before changing'}</small></div>
  <div class="split"><div>${pic(photos[1],'Ife')}<p>Shot 02 · She raises her hand, looking at Ade’s lip.</p></div>
  <div class="block">${line('Original · casual','1.2s')}${line('Alternate · hesitant','1.8s')}
    <h2>0.6s longer</h2><p>Check the pause before the touch and the timing in take 1. Keep all four drawings, Ade’s lines and the other scenes.</p>
    ${changed?primary('Check scene timing','g')+btn('Restore original','restore','link'):primary('Try the longer read','long')+btn('Keep original','e','link')}</div></div>`;
}
function storyboard(){
  return `<div class="section"><h2>Storyboard</h2><small>4 drawings approved</small></div>
    <div class="board">${shots.map((s,i)=>btn(panel(i)+`<span><b>${n(i+1)} &nbsp; ${s[1]}</b><small>${s[0]}</small></span>`,'shot'+i)).join('')}</div>`;
}
function animatic(){
  return `<div class="section"><h2>Scene animatic</h2><small>${changed?'Timing changed':approved?'Approved':'Ready for review'}</small></div>
  <div class="preview">${shots.map((_,i)=>panel(i)).join('')}</div>
  <div class="block"><h2>${changed?'Review Ife’s longer reading':'Review the 16-second scene'}</h2>
    <p>4 approved drawings · 3 lines · Night ambience · No music</p>
    <p>Watch from the first look to Ade’s reply. Review this scene on its own or in the episode. The next scene can stay in development.</p>
    <div class="actions">${primary('Review scene','watch')}${btn('Watch in episode','episodeWatch','outline')}
    ${changed?btn('Review reading','l','outline'):approved?btn('Open takes','h','outline'):btn('Try approved example','approved','outline')}</div></div>`;
}
function takes(){
  return `<div class="section"><h2>Scene takes</h2><small>${approved?'Approved edit':'Provisional edit'} · ${kept.size} of 2 in the cut</small></div>
    <div class="split">${[0,1].map(i=>btn(`<div class="duo">${[i*2,i*2+1].map(j=>kept.has(i)?pic(photos[j]):panel(j)).join('')}</div>
      <div class="padded"><small>Shots ${n(i*2+1)}–${n(i*2+2)} · 8s</small><h2>Take ${i+1} ${chev}</h2>
      <p>${i?'The touch and Ade’s reaction':'Ade looks across. Ife reaches out.'}</p>${lands([i*2,i*2+1])}<b>${takeStatus(i)}</b></div>`,'take'+i,'job')).join('')}</div>
    <div class="section">${btn('Try a repeated set-up','y','outline')}${btn('Check animatic','g','outline')}</div>`;
}
function promptFor(take,blocked=false){
  const pair=[take*2,take*2+1];
  return 'Parked car at night. Ife on the left, Ade on the right. '+(blocked?'Follow video 1 for the camera’s move in shot 01 and for where the two people are. Its blocks are not in the film. Use image 1 for shot 02’s composition, 2 for the car, 3 for Ade, 4 for Ife.':'Use images 1 and 2 for composition, 3 for the car, 4 for Ade, 5 for Ife.')+' Keep faces, clothes and light consistent. '+
    pair.map((i,j)=>{const [,camera,who,words,body,playing,lens]=shots[i];const cut=take?3:4;
      return (j?cut+'–8':'0–'+cut)+'s. '+camera+'. '+lens+' '+body+' '+playing+(words?' '+who+' says “'+words+'” with voice '+(who==='Ade'?1:2)+'.':'');}).join(' ')+
    ' No music, captions or extra voices.';
}
function takePage(){
  const pair=[take*2,take*2+1];
  // 299z: the same Take Score when a shot of the take has a blockout on file. The blockout rides as the camera.
  const blocked=withClip(take), price=priceOf(take);
  const head=heading('Take '+(take+1)+' · '+({i:'Take Score',j:'Returned',k:'Check job',z:'Take Score'}[page]),'Shots '+pair.map(i=>n(i+1)).join('–')+' · 8s · Scene time '+(take?'08–16s':'00–08s'),btn('All takes '+chev,'h','outline'));
  if(page==='k') return head+`<div class="block"><small>Submission interrupted</small><h2>Did the job go through?</h2>
    <p>The connection dropped after sending. Check the existing job before paying again.</p>
    ${line('Possible charge','Up to '+price)}${line('Retry','On hold')}${primary('Check provider status','status')}</div>`;
  if(page==='j') return head+`<div class="section"><h2>${shots[shot][1]}</h2>
    <div class="actions">${pair.map(i=>btn('Shot '+n(i+1),'compare'+i,i===shot?'primary':'outline')).join('')}</div></div>
    <div class="split compare"><div>${panel(shot)}<b>Drawing · ${shots[shot][0]}</b></div>
    <div>${pic(photos[shot])}<b>Returned take · sample still</b></div></div>
    <div class="block"><h2>${flagged?'Held out of the cut':kept.has(take)?'In the cut · Not yet watched':'Rejected · Drawings restored'}</h2>
    ${line('People · Every quarter second',flagged?'1 finding at 02.25s':'No findings')}
    <div class="tells" role="img" aria-label="32 samples across the take">${Array.from({length:32},(_,i)=>'<i'+(flagged&&i===9?' class="bad"':'')+'></i>').join('')}</div>
    ${flagged?line('Finding','A person appears beside the car'):''}
    ${line('Words',take?'“Thank you.” · Said once':'“What is it?” “Let me.” · Said once')}${line('Sound','The take’s own')}
    <div class="actions">${flagged?primary('Retake · '+price,'retake')+btn('Pass with a reason','pass','outline'):kept.has(take)?primary('Watch in the cut','cut')+btn('Retake','retake','outline')+btn('Reject','reject','outline'):primary('Put back in the cut','keep')}
    ${btn(flagged?'Clear the finding':'Try a finding','flag','outline')}${btn('Take Score','i','outline')}</div></div>`;
  const prompt=promptFor(take,blocked);
  const refs=blocked?[[pic(blockoutFrame),'Video 1 · Blockout'],[panel(1),'1 · Drawing'],[pic(photos[0]),'2 · Car'],[pic(photos[3]),'3 · Ade'],[pic(photos[1]),'4 · Ife']]:
    [...pair.map(i=>panel(i)),pic(photos[0]),pic(photos[3]),pic(photos[1])].map((im,i)=>[im,(i+1)+' · '+['Drawing','Drawing','Car','Ade','Ife'][i]]);
  const held=needsReview(take)||(changed && take===0);
  return head+`<div class="section"><h2>${take?'The touch':'The invitation'}</h2><small>${takeStatus(take)} · Sample request</small></div>
    <div class="split">${pair.map(i=>btn(`<div>${blocked&&!i?pic(blockoutFrame,'Shot 01 · Blockout'):panel(i)}</div><div><small>Shot ${n(i+1)} · ${shots[i][0]}${blocked&&!i?' · Blockout':''}</small><b>${shots[i][1]}</b><p>${shots[i][3]?'“'+shots[i][3]+'” ':''}${shots[i][4]}</p></div>`,'shot'+i,'plan')).join('')}</div>
    ${lands(pair)}
    <div class="block request"><b>Topview · Happy Wan · 16:9 · 1080p</b>
    <p>${blocked?'4 images · 1 clip':'5 images'} · ${take?'Ade’s voice':'Ade and Ife’s voices'}</p>
    ${blocked?line('Camera','Blockout · Shot 01 · 4s'):''}${line('Sound','The take’s own')}${line('Price',price)}${line('Topview balance',short?'$0.40 · $'+(costOf(take)-.4).toFixed(2)+' short':'$7.40')}
    <details${blocked?' open':''}><summary>Ordered references and exact prompt</summary><div class="refs">${refs.map(([im,name])=>'<div>'+im+'<small>'+name+'</small></div>').join('')}</div>
    <p>Voice 1 · Ade${take?'':' &nbsp; / &nbsp; Voice 2 · Ife'} · Kept lines</p><p>${prompt}</p></details>
    <div class="actions">${!approved||held?primary('Review scene first','g'):kept.has(take)?primary('View returned take','returned'):short?'<button class="primary" disabled>Approve and generate · '+price+'</button>':primary('Approve and generate · '+price,'quote')}
    ${approved&&!held&&!kept.has(take)?btn('Try returned example','returned','outline')+btn('Try interruption','interrupt','outline')+btn(short?'Restore the balance':'Try a short balance','short','outline'):''}</div></div>`;
}
// A take that keeps its sound spoke a line off its cue (R-32). The moved pause is shown before anything applies.
function conform(){
  const pictures='<div class="lane"><span>Picture</span><div>'+spans.map(([x,w],i)=>'<i class="pictureBar'+(i>1?' off':'')+'" data-number="'+n(i+1)+'" style="left:'+x*6.25+'%;width:'+w*6.25+'%">'+n(i+1)+'</i>').join('')+'</div></div>';
  const row=(name,at,cls)=>'<div class="lane"><span>'+name+'</span><div><i class="ifeBar '+cls+'" style="left:'+at*6.25+'%;width:7.5%">Let me.</i><i class="touch" style="left:50%">Touch</i></div></div>';
  return `<div class="section"><h2>Take 1 · Ife · “Let me.”</h2><small>${conformed?'Conformed':'Spoken 6 frames early'}</small></div>
    <div class="clock conform"><div class="ruler">${[0,4,8,12,16].map(v=>'<small>'+n(v)+'s</small>').join('')}</div>
    ${pictures}${row('Approved',5,'')}${row('With take 1',4.75,'moved')}</div>
    <div class="block">${line('Line starts','05s 00f → 04s 18f')}${line('Pause before the touch','1.8s → 2.05s · +6 frames')}
    <div class="actions">${conformed?btn('Undo','unconform','outline'):primary('Confirm · Pause +6 frames','conformOk')+btn('Keep approved timing · Retake','retake','outline')}${btn('Take 1','take0','outline')}</div></div>`;
}
// Script-stage findings (R-64): at their block, each with a repair. They are findings, never gates.
const found={0:['New place · No establishing view','Add a wide of the car','addShot'],2:['Only in the book · Why they stopped here','Add a line for Ade','addLine']};
function findings(){
  const open=Object.keys(found).filter(i=>!left.has(+i)).length;
  return `<div class="section"><h2>INT. ADE’S CAR · NIGHT</h2><small>${open?open+(open>1?' findings':' finding'):'No findings'}</small></div>
    <div class="script">${shots.map(([time,camera,actor,words,body],i)=>btn(`<span class="number">${n(i+1)}</span><div><p>${body}</p>${words?'<b>'+actor+'</b> &nbsp; “'+words+'”':''}</div>${chev}`,'shot'+i,'blockrow')+
      (found[i]&&!left.has(i)?'<div class="finding"><b>'+found[i][0]+'</b><span class="repairs">'+btn(found[i][1],found[i][2],'outline')+btn('Leave','leave'+i)+'</span></div>':'')).join('')}</div>
    <div class="section"><span></span>${primary('Performances','e')}</div>`;
}
// Three arrivals at one gate on three nights: one camera set-up, one take, three places in the cut (R-22).
function repeated(){
  const starts=[0,4.5,7.5,13,18,23,25.6,29.6,34.1,38.1,43.1,45.7,49.2,53.2,56.2,62.2,67.2,70.7], mine=[2,6,11];
  const stamp=v=>'00:'+n(Math.floor(v));
  return `<header><div class="trail">${btn(film,'a')}${chev}<span>Episode 2</span>${chev}<span>Scene 1</span>${btn('$18.40 spent','cost','money')}</div>
    <div class="head"><div><h1>The June nights</h1><p>Scene 01 &nbsp; · &nbsp; 1:11 &nbsp; · &nbsp; 17 shots</p></div>${btn('Suya at Midnight '+chev,'h','outline')}</div></header>
    <div class="section"><h2>Take 2 · The gate, three nights</h2><small>One set-up · 3 shots · 13s</small></div>
    <div class="trio">${mine.map((i,k)=>'<figure>'+pic(gates[k],'Shot '+n(i+1))+'<figcaption><b>Shot '+n(i+1)+'</b><small>'+['Thursday','Saturday','Monday'][k]+' · '+stamp(starts[i])+'</small></figcaption></figure>').join('')}</div>
    <div class="lands long" role="img" aria-label="Shots 03, 07 and 12 in the scene">${starts.slice(0,-1).map((at,i)=>'<i class="'+(mine.includes(i)?'on':'')+'" style="left:'+(at/70.7*100).toFixed(2)+'%;width:'+((starts[i+1]-at)/70.7*100).toFixed(2)+'%">'+(mine.includes(i)?n(i+1):'')+'</i>').join('')}</div>
    <div class="block">${line('Camera','Locked · Front step to the gate')}${line('Lands at',mine.map(i=>stamp(starts[i])).join(' · '))}${line('Sound','The take’s own')}</div>`;
}
function adoption(){
  return heading('Keep the existing edit','Review before adopting the scene workflow')+`<div class="block">
    <h2>Episode 1</h2>${line('Hand edits','Preserved')}${line('Unmatched voice clips','2 to review')}${line('Existing footage','Selections retained')}
    <p>Link the two recordings before using them as masters. Adoption would save a restore point and ask you to review the scene decisions.</p>
    ${primary('Keep existing workflow','decline')}</div>`;
}
function modal(title,body,actions=''){
  dialog.innerHTML=`<small>Turn 299 · Design review</small><h2 id="detail-title">${title}</h2>${body}<div class="actions">${actions}${btn('Close','close','outline')}</div>`;
  dialog.showModal();
}
function info(action){
  const [title,text]=examples[sequence.indexOf(page)];
  const view=page==='a'||page==='m'?'Whole film':action==='episodeWatch'||!isScene()?'Episode 1':'Scene 5';
  const panels={
    guide:[title,'<p>'+text+'</p><p>Use the bottom bar to switch examples. Names, timings, prices and approvals are for review. No generation, playback or real edits occur.</p>'],
    plan:['Eight-episode adaptation','<p>Novel → one episodic film. Preserve the same cast and story across eight episodes. Open an episode to inspect its progress.</p>'+Array.from({length:8},(_,i)=>btn('Episode '+n(i+1)+' · '+(i?'Outline approved':'In production')+chev,i?'ep'+i:'b','link')).join('')],
    cast:['Cast & places','<div class="duo">'+pic(photos[3])+pic(photos[1])+'</div><p>Ade and Ife share approved identities and voices across all eight episodes. The parked car has a dashboard view. Review costume and angle for each scene.</p>'],
    look:['Look & sound','<p>Natural light, warm interiors and restrained camera moves. Use the cast’s approved voices. Scene 5 keeps only the room tone and the two performances.</p>'],
    continuity:['Across the cut','<p>Check the car interior, seating and clothes from Suya at Midnight into The drive home. Review the end of Episode 1 against the opening of Episode 2 before approving its coverage.</p>'],
    cost:['Production spend',line('Voices & drawings','$3.40')+line('Settled footage','$'+(15+[...settled].reduce((sum,id)=>sum+costOf(id),0)).toFixed(2))+(pending?line('Uncertain charge','Up to '+priceOf(take)):'')+'<p>Illustrative amounts across all eight episodes. Only settled costs appear in the header.</p>'],
    quote:['Approve and generate · '+priceOf(take),'<p>The live decision would send '+(withClip(take)?'four images, the blockout clip':'five images')+', the permitted voice guides and the displayed prompt to Topview. Review the media and quote again if anything changes.</p><p>This example cannot send a request.</p>'],
    status:['Still unconfirmed','<p>Keep the job on hold until the provider confirms the outcome. No second request or charge was made.</p>'],
    script:['Episode screenplay','<p>Read the six scenes together and review their order. Open Scene 5 for its actual dialogue and coverage.</p>',primary('Read scene 5','d')],
    cut:[view+' in the Cut','<p>Open the same production timeline focused on '+view+'. The episode and scene pickers change the visible range. Edits share one undo history.</p>'],
    export:['Episode export',finished?'<p>The six scenes form one continuous range. Review voices, final mix and delivery settings before export. No file is rendered here.</p>':'<p>Suya at Midnight and The drive home still need final review. You can watch the rough cut now.</p>'],
    watch:[view+' · Review',view==='Scene 5'?'<p>Open this scene’s drawings and selected voices together in the Cut. Approval covers this scene only. The player is outside this review.</p>':finished?'<p>Review all six finished scenes and check the sound tail before export.</p>':'<p>The episode plays finished footage, then the working edit of scene 5 and the unfinished storyboard of scene 6. Gaps remain labelled. Reviewing a rough cut approves nothing.</p>'],
    retake:['Retake · '+priceOf(take),'<p>A new Take Score for the same shots. A finding is named among its exclusions.</p>'],
    pass:['Pass with a reason','<p>Watch the frames, then give the reason. The take goes into the cut with it.</p>'],
    addShot:['Add an establishing shot','<p>A new shot ahead of shot 01, drawn and timed like any other.</p>'],
    addLine:['Add a line','<p>A new dialogue block for Ade, marked as added.</p>'],
    decline:['Existing edit retained','<p>No production data or approval has changed.</p>']
  };
  panels.episodeWatch=panels.watch;
  if(action.startsWith('ep')&&/^ep\d$/.test(action)){
    const i=Number(action.slice(2));
    return modal('Episode '+n(i+1),'<p>'+(i===1?'Screenplay draft · Review scene coverage next.':'Outline approved · Develop the screenplay next.')+'</p><p>This episode shares the production cast, locations and style. Episode 1 is the worked example.</p>',primary('Explore Episode 1','b'));
  }
  if(action.startsWith('scene')){
    const [name,dur,image,status,desc]=scenes[+action.slice(5)];
    return modal(name,pic(image)+'<p>'+dur+' · '+(finished?'Finished':status)+'</p><p>'+(finished?'Ready for final review.':desc)+'</p>',btn('Back to episode','b','outline'));
  }
  modal(...panels[action]);
}
function draw(){
  stopSamples();
  $('.fy-prodrail').innerHTML=rail();
  $('#journey').dataset.screenLabel='299'+page+' '+examples[sequence.indexOf(page)][0];
  $('#journey').innerHTML=page==='a'?overview():page==='m'?setup():page==='n'?adoption():page==='y'?repeated():'bo'.includes(page)?episode():'ijkz'.includes(page)?takePage():scene();
  mountClient();
  $('#example').value=page;
  $('#prev').disabled=page==='a';
  $('#next').disabled=page===sequence.at(-1);
  $('.fy-prodwrap').scrollTop=0;
  if(location.hash!=='#299'+page) history.replaceState(null,'','#299'+page);
  $('#journey').focus({preventScroll:true});
}
function example(id){
  resetStudio();page=id;if(id==='c')modes.t='Read';shot='pqstv'.includes(id)?1:0;take=0;kept.clear();settled.clear();left.clear();
  changed=id==='l';approved='hijklowz'.includes(id);clip=id==='z';pending=id==='k';finished=id==='o';flagged=short=conformed=false;
  syncVoice();
  if(finished){kept.add(0);kept.add(1);settled.add(0);settled.add(1);}
  if(id==='j'){take=1;shot=2;settled.add(1);kept.add(1);}
  if(id==='w'){settled.add(0);kept.add(0);}
  draw();
}
function go(key){
  if(dialog.open&&!key.startsWith('play:')&&key!=='stop'){stopSamples();dialog.close();}
  if(key==='close'||studioAction(key)) return;
  if(key.length===1 && sequence.includes(key)) page=key;
  else if(key.startsWith('shot')){shot=+key.slice(-1);if(page!=='t'){report=false;page='t';modes.t='Read';};}
  else if(key.startsWith('compare')) shot=+key.slice(-1);
  else if(key.startsWith('take')){
    const id=+key.slice(-1);
    if(pending && take!==id) return info('status');
    take=id;if(Math.floor(shot/2)!==id)shot=id*2;page=pending?'k':'i';
  }
  else if(key==='approved'){approved=true;page='h';}
  else if(key==='returned'){settled.add(take);kept.add(take);flagged=false;shot=take*2;page='j';}
  else if(key==='interrupt'){pending=true;page='k';}
  else if(key==='keep'){kept.add(take);}
  else if(key==='reject'){kept.delete(take);finished=false;}
  else if(key==='flag'){flagged=!flagged;if(flagged)kept.delete(take);else kept.add(take);}
  else if(key==='short'){short=!short;}
  else if(key==='conformOk'){conformed=true;}
  else if(key==='unconform'){conformed=false;}
  else if(/^leave\d$/.test(key)){left.add(+key.slice(-1));}
  else if(key==='long'){changed=true;syncVoice();finished=false;page='l';}
  else if(key==='restore'){changed=false;syncVoice();page='e';}
  else return info(key);
  draw();
}
$('#example').innerHTML=examples.map(([label],i)=>`<option value="${sequence[i]}">299${sequence[i]} · ${label}</option>`).join('');
$('#example').onchange=e=>example(e.target.value);
$('#prev').onclick=()=>example(sequence[sequence.indexOf(page)-1]);
$('#next').onclick=()=>example(sequence[sequence.indexOf(page)+1]);
$('#guide').onclick=()=>info('guide');
$('#theme').onclick=e=>{e.target.textContent=document.documentElement.classList.toggle('dark')?'Light':'Dark';$('#studio')?.contentDocument.documentElement.classList.toggle('dark',document.documentElement.classList.contains('dark'));};
document.addEventListener('click',e=>{
  const key=e.target.closest('[data-do]')?.dataset.do;
  if(key)go(key);
});
// Any frame in the sequence opens from its own link, the newest included.
const initial=()=>example(/^#299[a-z]$/.test(location.hash)&&sequence.includes(location.hash.at(-1))?location.hash.at(-1):'p');
window.onhashchange=initial;
initial();
