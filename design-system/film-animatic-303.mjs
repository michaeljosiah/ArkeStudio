// Design review only. Reuse the approved fixture and build a local copy of ScenePreview.
// node design-system/film-animatic-303.mjs
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {clientDocument} from './film-journey-299.client.mjs';
const url=name=>new URL(name,import.meta.url);
const read=name=>readFileSync(url(name),'utf8').replaceAll('\r','');
mkdirSync(url('../.dev/'),{recursive:true});
const asset=(name,type='image/jpeg')=>'data:'+type+';base64,'+readFileSync(url('assets/'+name)).toString('base64');
const data={
  sheet:asset('film-journey-299-boards.png','image/png'),
  faces:['ade','ife'].map(n=>asset('juju-'+n+'.jpg')),
  photos:['c','f','d','e'].map(n=>asset('arke-score-292-'+n+'.jpg')),
  edges:[asset('film-player-298-wide.jpg'),asset('cut-scenes-293-bridge.jpg')],
  audio:['ade1','ife1','ife2','ade2'].map(n=>asset('film-journey-299-'+n+'.wav','audio/wav')),
  // Shot 01's blockout, recorded from the Stage in the 299 review build: people are plain blocks.
  blockout:[asset('film-journey-299-blockout.mp4','video/mp4'),asset('film-journey-299-blockout.jpg')]
};
// Use the same four shots as the approved example. Keep timing and identities in one fixture.
const shots=read('film-journey-299.js').split('const shots = ')[1].split(';\nconst examples')[0];
const fixture=read('film-journey-299.fixture.tsx').split('function Script(){')[0];
if(!shots.endsWith(']')||!fixture.includes('const host=parent.studioReview;'))throw Error('299 fixture changed');
const entry=fixture.replace('const host=parent.studioReview;',`
const demo=${JSON.stringify(data)};
const original=${shots};
const host=await example303();
`)+read('film-animatic-303.tsx');
// Connect the proposed review controls to the existing clock and table read in this build only.
const preview={name:'review-preview',setup(b){
  b.onLoad({filter:/[\\/]scene-workspace[\\/]preview\.tsx$/},({path})=>{
    let code=readFileSync(path,'utf8');
    for(const [needle,replacement] of [
      ['const { plan, notice: linesNotice','const { plan: nativePlan, notice: linesNotice'],
      ['const [solo, setSolo]', 'const plan = nativePlan ?? window.exampleTableRead; const [solo, setSolo]'],
      ['setPosition(next);','window.seek303=(window.seek303??0)+1;setPosition(next);'],
      ['const current = spanAt(spans, time);', 'window.useAnimaticClock({timeRef,time,playing,setPlaying,seek,totalSec,spans}); const current = spanAt(spans, time);']
    ]){
      if(code.split(needle).length!==2)throw Error('Recheck ScenePreview adapter at '+needle);
      code=code.replace(needle,replacement);
    }
    return {loader:'tsx',contents:code};
  });
}};
const {css,js}=await clientDocument({entry,plugins:[preview],standalone:true});
const head='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>303 · Suya at Midnight · Animatic review</title><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\' \'unsafe-inline\' blob:; img-src data: blob:; media-src data: blob:; font-src data:; style-src \'self\' \'unsafe-inline\'"></head>';
const style=read('film-animatic-303.css');
const body='<body><div id="root"><p>Loading the scene… Run node design-system/film-animatic-303.mjs to build the local Studio review.</p></div>';
const end='</body></html>';
const app=js.replace(/<\/script/gi,'<\\/script');
const complete=head.replace('</head>',()=>'<style>'+css+style+'</style></head>')+body+'<script type="module">'+app+'</script>'+end;
writeFileSync(url('../.dev/film-animatic-303.html'),complete);
// A small tracked launcher opens the generated, offline HTML at the requested example.
writeFileSync(url('film-animatic-303.review.html'),'<!doctype html><meta charset="utf-8"><title>303 · Review</title><p>Build with node design-system/film-animatic-303.mjs first.</p><a href="../.dev/film-animatic-303.html">Open the animatic review</a><script>location.replace(document.querySelector("a").href+location.hash)</script>\n');
