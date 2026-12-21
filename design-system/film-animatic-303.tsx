// All edits in this example stay in this tab. Neither approval nor playback calls a provider.
import {ScenePreview} from './screens/scene-workspace/preview';
import {dismissPlayback,clearPlaylist} from './lib/audio';
import {STAGE_CAMERA_EVALUATOR_VERSION} from '@arke-studio/contracts';
const {useState,useRef,useLayoutEffect}=React;
shots.forEach((s,i)=>{s.description=original[i][4];});
const media=window.fixtureMedia;
window.fixtureMedia=path=>path.endsWith('accepted-still.jpg')?demo.photos[3]:path.endsWith('blockout-01.mp4')?demo.blockout[0]:path.endsWith('blockout-01.jpg')?demo.blockout[1]:media(path);
// Shot 01's recorded blockout, filed on the shot as the Stage files it: a clip and its opening frame.
const blockoutFiles=[{id:'art_blockout_01',kind:'video',file:'blockout-01.mp4'},{id:'art_blockout_01_open',kind:'image',file:'blockout-01.jpg'}];
const blockedScene={...scene,shots:scene.shots.map((s,i)=>i?s:{...s,staging:{...s.staging,playblast:{artifactId:'art_blockout_01',openingFrameArtifactId:'art_blockout_01_open',
  version:s.staging.version,evaluatorVersion:STAGE_CAMERA_EVALUATOR_VERSION,look:'lit',blocking:{owner:'shot',sceneVersion:null}}}})};
async function example303(){
  const image=new Image();image.src=demo.sheet;await image.decode();
  const panel=document.createElement('canvas');panel.width=image.width/2;panel.height=image.height/2;
  const images=original.map((_,i)=>{
    panel.getContext('2d').drawImage(image,-(i%2)*panel.width,-Math.floor(i/2)*panel.height);
    return panel.toDataURL('image/jpeg',.96);
  });
  const blocks=original.flatMap((s,i)=>[{i,id:'blk_act_'+i,kind:'action',text:s[4]},
    ...(i===2?[]:[{i,id:'blk_line_'+i,kind:'dialogue',speaker:s[2].toLowerCase(),text:s[3]}])]);
  return {images,blocks,view:'animatic',selected:0,score:{},faces:demo.faces,dark:false,stages:{},stale:[],durations:[1.1,1.2,0,1.4],
    audio:demo.audio,notice:()=>{},shots:original.map((s,i)=>({name:s[1],action:s[4],camera:s[6],sec:[4,4,3,5][i]}))};
}
window.exampleTableRead={items:production.performances.map(p=>({lineId:Object.keys(production.performanceReview.selections).find(id=>production.performanceReview.selections[id].performanceId===p.id),file:p.file,route:'kept'}))};
const examples=[
  ['a','Watch the scene'],['b','Review & approve'],['c','A longer reading'],
  ['d','Missing picture'],['e','Compare with the Cut'],['f','In the episode'],
  ['g','A blockout plays'],['h','Choose the picture']
];
const frames=[0,96,192,264,384],fps=24;
const pad=n=>String(n).padStart(2,'0');
const stamp=f=>[Math.floor(f/1440),Math.floor(f/24)%60,Math.floor(f%24)].map(pad).join(':');
const clamp=(n,a,b)=>Math.max(a,Math.min(n,b));
const originalFrame=()=>({long:false,music:false,source:'drawing'});
const quote=i=>original[i][2]+' · “'+original[i][3]+'”';
const starts=[1,5,8,12.6];
const noFiles=[];
const timeOf=i=>starts[i];
const currentShot=f=>clamp(frames.filter(n=>n<=f).length-1,0,3);
let clock;
window.useAnimaticClock=api=>{
  useLayoutEffect(()=>{clock=api;});
  useLayoutEffect(()=>()=>{clock=null;},[]);
};
let audioContext,buffers,scheduled=[];
function stopMix(){
  scheduled.forEach(s=>s.stop());scheduled=[];
}
function initMix(){
  if(audioContext){void audioContext.resume();return;}
  const ctx=audioContext=new AudioContext({sampleRate:48000});
  void ctx.resume();
  // The approved 299 examples are PCM16 mono WAV files. Decode them synchronously in
  // the play gesture so the first frame and sound can start together on a phone.
  buffers=demo.audio.map(url=>{
    const bytes=atob(url.split(',')[1]);
    const v=new DataView(Uint8Array.from(bytes,c=>c.charCodeAt(0)).buffer);
    const begin=bytes.indexOf('data')+8;
    const pcm=ctx.createBuffer(1,v.getUint32(begin-4,true)/2,v.getUint32(24,true));
    const channel=pcm.getChannelData(0);
    for(let i=0;i<pcm.length;i++)channel[i]=v.getInt16(begin+i*2,true)/32768;
    return pcm;
  });
  // Quiet night air, a brief paper rustle, and an optional original temp cue.
  let seed=12,air=0;
  const noise=()=>{seed=(seed*16807)%2147483647;return seed/1073741824-1;};
  for(const k of [4,5,6]){
    const pcm=ctx.createBuffer(1,Math.round(ctx.sampleRate*(k===5?.55:16)),ctx.sampleRate);
    const channel=pcm.getChannelData(0);
    for(let i=0;i<pcm.length;i++){
      const t=i/ctx.sampleRate,beat=t%2,frequency=[196,246.94,293.66,220,196,329.63,246.94,196][Math.floor(t/2)];
      air=.98*air+.02*noise();
      channel[i]=k===4?.052*air:k===5?.043*noise()*Math.sin(Math.PI*i/pcm.length)**2:
        .033*Math.sin(2*Math.PI*frequency*beat)*Math.exp(-beat*2.4)*Math.min(beat*24,1);
    }
    buffers.push(pcm);
  }
}
function schedule(time,end,edit){
  stopMix();
  if(!audioContext)return;
  const at=audioContext.currentTime;
  const cues=[[0,1],[edit.long?2:1,5],[3,12.6],[4,0],[5,8],...(edit.music?[[6,0]]:[])];
  for(const [id,start] of cues){
    const offset=Math.max(0,time-start),duration=Math.min(end,start+buffers[id].duration)-Math.max(start,time);
    if(duration<=0)continue;
    const s=audioContext.createBufferSource();s.buffer=buffers[id];s.connect(audioContext.destination);
    s.start(at+Math.max(0,start-time),offset,duration);scheduled.push(s);
  }
}
const initial=()=>/^#303[a-h]$/.test(location.hash)?location.hash.at(-1):'a';
function Review({id}){
  // In two examples shot 01 has a blockout on file as well as its drawing. Preview as shipped plays a current blockout
  // ahead of a drawing; choosing the drawing is the proposal, shown here by leaving the blockout off the shot. Which
  // picture plays is part of the edit, like a reading or the music: an approval pins it, and changing it afterwards
  // is a change to review.
  const blocked='gh'.includes(id);
  const [edit,setEdit]=useState({long:id==='c',music:false,source:blocked?'blockout':'drawing'});
  const [baseline,setBaseline]=useState('ce'.includes(id)?originalFrame():null);
  const [prior,setPrior]=useState(null);
  const [missing,setMissing]=useState(id==='d');
  const [compare,setCompare]=useState(false);
  const [mixed,setMixed]=useState(id==='e');
  const [choosing,setChoosing]=useState(id==='h');
  const [panel,setPanel]=useState('bd'.includes(id)?'check':'ce'.includes(id)?'change':id==='f'?'episode':'watch');
  const [loop,setLoop]=useState(false),[range,setRange]=useState(false);
  const [frame,setFrame]=useState(0);
  const [open,setOpen]=useState(false),[audioError,setAudioError]=useState(false);
  const offset=panel==='episode'?530*fps:0;
  const which=currentShot(frame);
  const changed=baseline&&(baseline.long!==edit.long||baseline.music!==edit.music||baseline.source!==edit.source);
  const active=compare==='prior'?prior:compare&&baseline?baseline:edit;
  const source=active.source;
  useLayoutEffect(()=>{host.audio=demo.audio.slice();host.audio[1]=demo.audio[active.long?2:1];dismissPlayback();clearPlaylist();},[active]);
  const gap=missing&&!compare;
  const from=range?96:0,to=range?192:384;
  const healthy=!!baseline&&!changed&&!missing;
  const stateLabel=missing?'1 picture missing':changed?'Review changes':healthy?'Scene approved':'Ready for review';
  const status=missing?'warn':changed?'warn':healthy?'good':'';
  function pause(){clock?.setPlaying(false);stopMix();}
  function seek(f){clock?.seek(clamp(f,0,384)/fps);}
  function modify(patch){pause();setEdit({...edit,...patch});setCompare(false);}
  const info=useRef({});
  info.current={from,to,active,loop,range,compare};
  useLayoutEffect(()=>{
    let raf,previous=-1,was=false,lastTime=0,epoch=0,lastEdit,lastSeek;
    const tick=now=>{
      const cfg=info.current;
      if(clock){
        let t=clock.timeRef.current;
        if(clock.playing&&cfg.range&&(t<cfg.from/fps||t>=cfg.to/fps)){
          if(t<cfg.from/fps||cfg.loop){clock.seek(cfg.from/fps);t=cfg.from/fps;}
          else{clock.setPlaying(false);t=(cfg.to-1)/fps;clock.seek(t);}
        }
        if(was&&!clock.playing&&cfg.loop&&!cfg.range&&t>=16){clock.seek(0);clock.setPlaying(true);}
        const f=clamp(Math.floor(t*fps+.00001),0,384);
        if(previous!==f){setFrame(f);previous=f;}
        if(clock.playing){
          if(!was||lastSeek!==window.seek303||lastEdit!==cfg.active||Math.abs(t-lastTime-(now-epoch)/1000)>.045){
            if(!was){dismissPlayback();clearPlaylist();}
            schedule(t,cfg.to/fps,cfg.active);
          }
        }else if(was)stopMix();
        was=clock.playing;lastTime=t;epoch=now;lastEdit=cfg.active;lastSeek=window.seek303;
      }
      raf=requestAnimationFrame(tick);
    };
    raf=requestAnimationFrame(tick);
    const start={a:0,b:120,c:132,d:200,e:292,f:0,g:30,h:30}[id];
    clock?.seek(start/fps);
    const gesture=()=>{try{initMix();}catch{setAudioError(true);}};
    document.addEventListener('click',gesture,true);
    return ()=>{cancelAnimationFrame(raf);document.removeEventListener('click',gesture,true);stopMix();dismissPlayback();clearPlaylist();};
  },[]);
  const pictures=React.useMemo(()=>{
    const out={...production,selections:{...production.selections},takes:production.takes.map(t=>({...t}))};
    if(gap)delete out.selections.sh_03;
    if(mixed&&!compare)out.takes[3].media='accepted-still.jpg';
    return out;
  },[gap,mixed,compare]);
  const changedNote=baseline&&baseline.long!==edit.long;
  const lineIndex=[0,1,3].find(i=>frame/fps>=starts[i]&&frame/fps<starts[i]+(i===1&&active.long?1.8:host.durations[i]));
  // Pacing, shot coverage, continuity, and dialogue and mix are computed. A check shows only where it fails.
  const findings=audioError?[{name:'Dialogue & mix',reason:'A reading did not load',at:0}]:[];
  const failing=findings.length+(missing?1:0);
  const canApprove=!failing&&!compare;
  const button=(title,action,cls='')=><button type="button" className={cls} onClick={action}>{title}</button>;
  const pick=(title,target)=><button type="button" aria-pressed={panel===target} onClick={()=>setPanel(target)}>{title}</button>;
  const sectionTitle=panel==='episode'?'Episode 1 · Scene 05':panel==='check'?'Review this edit':panel==='change'?'What changed?':'Scene mix';
  return <div className="review303">
    <header className="context303"><b>Arke Studio</b><span>Na Love or Juju</span><i>›</i><span>Episode 1</span><i>›</i><span>Scene 05</span></header>
    <main>
      <div className="headline"><div><small>ANIMATIC &nbsp; / &nbsp; 4 SHOTS · 16s · 24 FPS</small><h1>Suya at Midnight</h1></div>
        <span role="status" className={'state '+status}>{stateLabel}</span></div>
      <div className="reviewGrid">
        <div className="screen">
          <div className="tools303">
            <div className="switch303">
              <button aria-pressed={!compare} onClick={()=>setCompare(false)}>Working Cut</button>
              <button disabled={!baseline} aria-pressed={compare===true} onClick={()=>setCompare(true)}>Approved animatic</button>
            </div>
            <span className="clock303">{stamp(offset+frame)}</span>
          </div>
          <div className="picture303" onClickCapture={e=>{
            if(e.target.closest('.fy-swpreview__lines-play'))pause();
            if(e.target.closest('.fy-swpreview__filmstrip,.fy-swpreview__restart'))setRange(false);
          }}>
            <ScenePreview production={pictures} scene={blocked&&source==='blockout'?blockedScene:scene} artifacts={blocked?blockoutFiles:noFiles} boards={[]} worldId={world.meta.worldId} worldSlug={film} sheets={world.sheets} aspect="16:9"/>
          </div>
          <div className="cue303" aria-live="off">
            <span>SHOT {pad(which+1)}</span>
            <b>{gap&&which===2?'Gap · Shot 03 needs a picture':lineIndex!==undefined?quote(lineIndex):mixed&&!compare&&which===3?'Stand-in still · dialogue unchanged':which===2?'Paper rustles · no dialogue':original[which][6]}</b>
            {blocked&&which===0&&<span className="source303">
              <button type="button" aria-haspopup="dialog" aria-expanded={choosing&&!compare} disabled={!!compare} onClick={()=>setChoosing(!choosing)}>{source==='blockout'?'Blockout':'Drawing'} ▾</button>
              <a href="../design-system/film-journey-299.review.html#299r">Edit Stage</a>
              {choosing&&!compare&&<div className="choose303" role="dialog" aria-label="Shot 01 picture">
                {[['drawing','Drawing',images[0]],['blockout','Blockout',demo.blockout[1]]].map(([key,name,src])=>
                  <button type="button" key={key} aria-pressed={source===key} onClick={()=>{modify({source:key});setChoosing(false);}}><img alt="" src={src}/><b>{name}</b></button>)}
              </div>}
            </span>}
          </div>
          <div className="controls303">
            {button('−1 frame',()=>{pause();seek(frame-1);})}
            {button('+1 frame',()=>{pause();seek(frame+1);})}
            <button aria-pressed={range} onClick={()=>{pause();setRange(!range);if(!range)seek(96);}}>04–08s only</button>
            <button aria-pressed={loop} onClick={()=>setLoop(!loop)}>Loop</button>
          </div>
          <div className="lanes303">
            <input type="range" aria-label="Seek by frame" min={0} max={384} value={frame} onChange={e=>{setRange(false);seek(+e.target.value);}}/>
            <div className="ticks303">{[0,4,8,12,16].map(i=><span key={i}>{pad(i)}s</span>)}</div>
            <div className="track303"><label>Picture</label><div>{original.map((s,i)=>
              <button key={i} aria-pressed={i===which} style={{flex:frames[i+1]-frames[i]}} title={s[1]} onClick={()=>{setRange(false);seek(frames[i]);}}>
                {gap&&i===2?'Gap':mixed&&!compare&&i===3?'Still':source==='blockout'&&i===0?'Blockout':pad(i+1)}</button>)}</div></div>
            {['Ade','Ife'].map((speaker,j)=><div key={j} className="track303"><label>{speaker}</label><div>
              {(j?[1]:[0,3]).map(i=><button key={i} title={quote(i)} aria-label={quote(i)} className={j?'ife303':'ade303'} onClick={()=>{setRange(false);seek(Math.ceil(starts[i]*fps));}}
                style={{left:starts[i]*6.25+'%',width:(i===1&&active.long?1.8:host.durations[i])*6.25+'%'}}>▥</button>)}
            </div></div>)}
            <div className="track303"><label>Sound</label><div><span>Night air · Paper at 8s{active.music?' · Temp keys':''}</span></div></div>
            <i style={{left:frame/384*100+'%'}}/>
          </div>
        </div>
        <aside>
          <nav className="switch303">{pick('Mix','watch')}{pick('Review','check')}{pick('Changes','change')}{pick('Episode','episode')}</nav>
          <h2>{sectionTitle}</h2>
          {audioError&&<p role="alert">Audio unavailable. Check playback before approval.</p>}
          {missing&&<div className="warning303" role="alert"><b>Shot coverage · Shot 03 · 08–11s</b><p>No picture</p>
            {button('Restore drawing',()=>{setMissing(false);setPanel('check');})}</div>}
          {panel==='episode'&&<>
            <p>The same 16 seconds on the episode clock. Only scene 05 plays in this example.</p>
            <ol className="contextList">
              {['04 · Ofada for Two','05 · Suya at Midnight','06 · The drive home'].map((n,i)=><li key={n}>
                <img src={[demo.edges[0],images[0],demo.edges[1]][i]} alt=""/><div><b>{n}</b><small>{['Finished · ends 08:50','08:50 – 09:06','Needs drawings · 09:06'][i]}</small></div>
              </li>)}
            </ol><p>Scene 06 can stay unfinished. No crossing cue in this cut depends on it.</p></>}
          {panel==='watch'&&<>
            <p>Three kept lines. Leave the pause after Ife’s “Let me.” and listen for the paper as she reaches.</p>
            <div className="readings303">
              {[0,1,3].map(i=><button key={i} onClick={()=>{setRange(false);seek(Math.ceil(timeOf(i)*fps));}}>
                <img alt="" src={host.faces[i===1?1:0]}/><span><b>{original[i][2]}</b><small>{original[i][3]}</small></span><em>{timeOf(i)}s</em></button>)}
            </div>
            <label className="check303"><input type="checkbox" disabled={!!compare} checked={active.music} onChange={()=>modify({music:!edit.music})}/>Temporary piano cue</label>
            <p className="fine">Night air and paper are sound guides. Demo readings use local voices.</p></>}
          {panel==='change'&&<>
            {!baseline?<p>Approve the scene to keep a playable comparison.</p>:<>
              <p>{changedNote?(edit.long?'Ife’s line now ends at 6.8s. The pause before the touch shrinks by 0.6s.':'Ife’s line now ends at 6.2s. The pause grows by 0.6s.'):'Dialogue timing matches the approved version.'}</p>
              {prior&&<button aria-pressed={compare==='prior'} onClick={()=>setCompare(compare==='prior'?false:'prior')}>{compare==='prior'?'Playing prior approval · Back to Cut':'Compare prior approval'}</button>}
              {changedNote&&<div className="diff303"><span>Approved · {baseline.long?'1.8':'1.2'}s</span><i style={{width:baseline.long?'90%':'60%'}}/><span>Working · {edit.long?'1.8':'1.2'}s</span><i style={{width:edit.long?'90%':'60%'}}/></div>}
              {baseline.source!==edit.source&&<p>Shot 01 now plays its {edit.source}. The approved animatic plays its {baseline.source}.</p>}
              {changed&&baseline.source===edit.source&&<p>{changedNote?'Review take 1 and listen to the changed pause.':'Review the scene mix.'} All four drawings remain approved.</p>}
              {baseline.music!==edit.music&&<p>Temporary music changed. Take prompts are unchanged.</p>}
              {button(changedNote?'Restore approved reading':'Try alternate reading',()=>{modify({long:!edit.long});seek(120);})}
              <hr/><label className="check303"><input type="checkbox" checked={mixed} onChange={()=>setMixed(!mixed)}/>Use a stand-in still for shot 04</label>
              <p>Switch between the Cut and approved animatic at the same frame. This example uses a photo in place of footage.</p>
              {button('Go to shot 04',()=>{setRange(false);seek(288);})}
            </>}
          </>}
          {panel==='check'&&<>
            <p>Scene 05 only · 00–16s</p>
            <div className="readiness303">
              <span>Screenplay <b>Revision 3</b></span><span>Readings <b>3 of 3</b></span>
              <span>Pictures <b>{missing?3:4} of 4</b></span><span>Music <b>{edit.music?'Temporary':'None'}</b></span>
              <span>Checks <b>{failing?failing+' to fix':'4 passed'}</b></span>
            </div>
            {findings.map(f=><div className="finding303" key={f.name} role="alert"><b>{f.name}</b><span>{f.reason}</span>
              {button('Go to '+String(Math.floor(f.at/fps)).padStart(2,'0')+'s',()=>{setRange(false);seek(f.at);})}</div>)}
            {healthy&&<p>Approved · Pinned for comparison</p>}
          </>}
          <div className="decision303">
            {panel!=='check'?button(healthy?'View approval':'Review scene',()=>setPanel('check'),'solid303'):
              healthy?button('Compare versions',()=>{setPanel('change');setCompare(true);},'solid303'):
              <button disabled={!canApprove} className="solid303" onClick={()=>{pause();setOpen(true);}}>Approve scene…</button>}
          </div>
        </aside>
      </div>
    </main>
    <footer>
      <b>303 · Design review</b>
      <select aria-label="Example" value={id} onChange={e=>location.hash='303'+e.target.value}>
        {examples.map(([key,name])=><option key={key} value={key}>303{key} · {name}</option>)}
      </select>
      <button onClick={()=>document.documentElement.classList.toggle('dark')}>Theme</button>
    </footer>
    {open&&<dialog aria-label="Confirm scene approval" ref={el=>{if(el&&!el.open)el.showModal();}} onCancel={()=>setOpen(false)}>
      <small>EPISODE 1 · SCENE 05</small><h2>Approve Suya at Midnight?</h2>
      <p>Keep a read-only copy of these 384 frames, {edit.source==='blockout'?'three drawings, one blockout':'four drawings'}, three readings, cue placements and the mix{edit.music?' with temporary piano':''}.</p>
      <p>This offline example resets when you switch examples. No charge or submission.</p>
      {button('Cancel',()=>setOpen(false))} {button('Pin approved animatic',()=>{if(!canApprove)return;setPrior(baseline);setBaseline({...edit});setCompare(false);setOpen(false);setPanel('change');},'solid303')}
    </dialog>}
  </div>;
}
const root=createRoot(document.getElementById('root'));
function render(){const id=initial();root.render(<MemoryRouter><Review key={id} id={id}/></MemoryRouter>);}
window.onhashchange=render;
render();
