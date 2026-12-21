import {openChrome,until} from '../scripts/lib/chrome.mjs';
import {mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const dir=fileURLToPath(new URL('../.dev/turn303/',import.meta.url));
mkdirSync(dir,{recursive:true});
const {cdp,evaluate:js,screenshot,close}=await openChrome();
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const size=async(width,height,scale=1)=>{
  await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:scale,mobile:width<600});
  await pause(160);
};
const select=async id=>{
  await js("location.hash='303"+id+"'");
  await until(()=>js("document.querySelector('footer select')?.value==='"+id+"'"));
  await pause(300);
};
const click=async selector=>{
  await js("document.querySelector("+JSON.stringify(selector)+").click()");
  await pause(90);
};
const native='.fy-swpreview__toggle';
const press=async label=>{
  await js("[...document.querySelectorAll('button')].find(b=>b.textContent==="+JSON.stringify(label)+").click()");
  await pause(100);
};
const clock=()=>js("document.querySelector('.clock303').textContent");
const state=()=>js("document.querySelector('.state').textContent");
const source=()=>js("Array.from(document.querySelectorAll('.fy-swpreview__viewport img[src]'),i=>i.src.length)");
const clean=async()=>assert.deepEqual(await js("window.err"),[]);
try{
  await cdp("Page.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument",{source:`
    window.err=[];window.onerror=(m,u,l,c,e)=>err.push(m+' '+e?.stack?.slice(0,230));
    window.addEventListener('unhandledrejection',e=>err.push(String(e.reason)));
    window.offsets=[];
    const start=AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start=function(...args){offsets.push([this.buffer.duration,args[1]]);return start.apply(this,args)};
  `});
  await size(1360,1010);
  await cdp('Page.navigate',{url:new URL('../.dev/film-animatic-303.html',import.meta.url).href});
  await until(()=>js("!!document.querySelector('.fy-swpreview__toggle')"));
  await pause(350);
  for(const [width,kind] of [[1360,'desktop'],[1090,'compact'],[390,'phone']]){
    for(const id of 'abcdefgh'){
      await size(width,1010);
      await select(id);
      if(width===390){
        const h=await js("['header','main','footer'].reduce((s,k)=>s+document.querySelector(k).scrollHeight,0)");
        await size(width,h+4,1.5);
      }
      assert(await js("document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth+1"),'Overflow '+kind+id);
      assert(await js("[...document.images].filter(i=>i.hasAttribute('src')).every(i=>i.complete&&i.naturalWidth)"),'Missing image '+id);
      console.log(kind,id,await clock(),await state(),await source());
      await screenshot(dir+kind+'-303'+id+'.png');
      await clean();
    }
  }
  await size(1360,1010);
  await select('a');
  await click('.fy-swpreview__filmstrip button:nth-child(2)');
  assert.equal(await clock(),'00:04:00');
  await press('+1 frame');
  assert.equal(await clock(),'00:04:01');
  await press('−1 frame');
  await press('04–08s only');
  await press('Loop');
  await click(native);
  await pause(4130);
  await click(native);
  assert.match(await clock(),/^00:04:/);
  await click('.fy-swpreview__lines-play');
  await clean();
  await select('b');
  const approve=async()=>{
    assert.equal(await js("document.querySelectorAll('aside .check303, .finding303').length"),0);
    assert.equal(await js("document.querySelector('.decision303 button').disabled"),false);
    await press('Approve scene…');
    assert(await js("!!document.querySelector('dialog[open]')"));
    await press('Cancel');await press('Approve scene…');await press('Pin approved animatic');
    assert.equal(await state(),'Scene approved');
  };
  await approve();
  await select('c');
  assert.equal(await clock(),'00:05:12');
  await press('Approved animatic');
  assert.equal(await clock(),'00:05:12');
  await js("offsets.length=0");await click(native);await click(native);
  assert(await js('offsets.some(([len,t])=>len===1.2&&t>=.49&&t<.7)'),JSON.stringify(await js('offsets')));
  await press('Working Cut');await click(native);await click(native);
  assert(await js('offsets.some(([len,t])=>len===1.8&&t>.5)'));
  await press('Review');await approve();await press('Compare prior approval');
  await select('d');
  await press('Review');
  assert(await js("document.querySelector('.decision303 button').disabled"));
  await press('Restore drawing');assert.equal(await state(),'Ready for review');
  await select('e');
  const still=await source(),before=await clock();
  await press('Approved animatic');
  assert.notDeepEqual(still,await source());
  assert.equal(await clock(),before);
  await select('f');assert.equal(await clock(),'08:50:00');
  // A shot with a blockout on file plays it, through the same preview: the Stage's own record, its people plain blocks.
  const lane=()=>js("[...document.querySelectorAll('.track303')[0].querySelectorAll('button')].map(b=>b.textContent.trim()).join('/')");
  const kind=()=>js("document.querySelector('.fy-swpreview__kind').textContent");
  await select('g');
  assert.equal(await lane(),'Blockout/02/03/04');assert.equal(await kind(),'motion · blockout');
  assert(await js("document.querySelector('.fy-swpreview__viewport video')?.videoWidth===960&&!document.querySelector('.choose303')"));
  await press('Blockout ▾');
  assert.equal(await js("document.querySelectorAll('.choose303 button').length"),2);
  await press('Drawing');await pause(300);
  assert.equal(await lane(),'01/02/03/04');assert.equal(await kind(),'still · animatic');
  assert(await js("!document.querySelector('.choose303')&&[...document.querySelectorAll('.source303>button')][0].textContent.startsWith('Drawing')"));
  await select('h');
  assert.equal(await js("document.querySelector('.choose303 [aria-pressed=true]').textContent"),'Blockout');
  // An approval pins the picture each shot plays. Choosing the drawing afterwards is a change to review, and the
  // approved animatic still plays the blockout.
  await select('g');await press('Review');await approve();
  await press('Blockout ▾');await press('Drawing');await pause(300);
  assert.equal(await state(),'Review changes');assert.equal(await kind(),'still · animatic');
  await press('Approved animatic');await pause(300);
  assert.equal(await lane(),'Blockout/02/03/04');assert.equal(await kind(),'motion · blockout');
  assert(await js("document.querySelector('.source303>button').disabled"));
  await press('Working Cut');await pause(300);
  assert.equal(await lane(),'01/02/03/04');assert.equal(await kind(),'still · animatic');
  await clean();
  await press('Theme');await clean();
  console.log('Passed transport, approval, gap, comparison, episode and blockout checks');
}finally{await close()}
