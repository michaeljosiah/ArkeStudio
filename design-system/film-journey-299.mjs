// Turn 299 is a review proposal. Registration in the design master awaits the owner's decision.
// node design-system/film-journey-299.mjs [--portable]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { clientDocument } from './film-journey-299.client.mjs';
import { screens } from './film-player-298.app.mjs';
const at = name => new URL(name, import.meta.url);
const read = name => readFileSync(at(name), 'utf8');
const tokens = '_ds/specone-design-system-b87656f3-7e74-4657-8cc8-d1409352969e/tokens';
const portable = process.argv.includes('--portable');
const data = (name, mime) => 'data:' + mime + ';base64,' + readFileSync(at(name)).toString('base64');
const styles = [...['fonts','colors','typography','spacing','effects'].map(n => tokens+'/'+n+'.css'),
  'film-player-298.app.css', 'film-journey-299.css'];
const css = styles.map(name => {
  if (!portable) return '<link rel="stylesheet" href="'+name+'">';
  const sheet = read(name).replace(/url\("([^"]+\.woff2)"\)/g, (_, file) =>
    'url("'+data(tokens+'/'+file,'font/woff2')+'")');
  return '<style>'+sheet+'</style>';
}).join('\n');

// Retain Studio’s title bar. The proposed rail follows the production, episode and scene.
const source = screens.publish.html;
const boundary = source.indexOf('<div class="fy-prodrail">');
if (boundary < 0) throw Error('The production rail has moved');
const shell = source.slice(0,boundary).replace('class="fy-titlebar ', 'inert class="fy-titlebar ')
  + '<aside class="fy-prodrail" aria-label="Production navigation"></aside>';
const peaks = ['ade1','ife1','ife2','ade2'].map(name=>{
  const wav=readFileSync(at('assets/film-journey-299-'+name+'.wav'));
  const start=wav.indexOf('data')+8;
  const samples=Math.floor((wav.length-start)/128);
  return Array.from({length:64},(_,i)=>{
    let high=0;
    for(let j=0;j<samples;j++)high=Math.max(high,Math.abs(wav.readInt16LE(start+2*(samples*i+j))));
    return Math.max(5,Math.round(100*Math.sqrt(high/32768)));
  });
});
const js = read('film-journey-299.workspaces.js')+'\n'+read('film-journey-299.js');
const script = portable ? '<script>'+js.replace(/assets\/[\w-]+\.(?:jpg|png|wav)/g, file =>
  data(file,file.endsWith('.wav')?'audio/wav':file.endsWith('.png')?'image/png':'image/jpeg'))+'</script>'
  : '<script src="film-journey-299.workspaces.js"></script><script src="film-journey-299.js"></script>';
mkdirSync(at('../.dev/'),{recursive:true});
const bridge = await clientDocument()+
  'window.sheetData='+JSON.stringify(data('assets/film-journey-299-boards.png','image/png'))+';'+
  'window.actorImages='+JSON.stringify(['ade','ife'].map(x=>data('assets/juju-'+x+'.jpg','image/jpeg')))+';'+
  'window.voiceData='+JSON.stringify(['ade1','ife1','ife2','ade2'].map(x=>data('assets/film-journey-299-'+x+'.wav','audio/wav')))+';';
if(!portable)writeFileSync(at('../.dev/film-journey-299.client.js'),bridge);
const embed=portable?'<script>'+bridge+'</script>':'<script src="../.dev/film-journey-299.client.js"></script>';
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Turn 299 · Na Love or Juju · Direct a scene</title>
${css}</head><body>
<div class="app298 fj299">${shell}<div class="fy-prodwrap"><main id="journey" tabindex="-1"></main></div></div></div></div>
<nav id="review" aria-label="Prototype controls">
  <strong>299 <span>· Design review</span></strong>
  <button id="prev" aria-label="Previous example">←</button><select id="example" aria-label="Review example"></select>
  <button id="next" aria-label="Next example">→</button>
  <button id="guide">Walkthrough</button><button id="theme" aria-label="Switch light and dark appearance">Dark</button>
</nav>
<dialog aria-labelledby="detail-title"></dialog>
<script>const peaks=${JSON.stringify(peaks)};</script>
${embed}${script}</body></html>`;
if (portable) mkdirSync(at('../.dev/'),{recursive:true});
writeFileSync(at((portable?'../.dev/':'')+'film-journey-299.review.html'),html);
