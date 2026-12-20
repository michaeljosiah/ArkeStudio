// Run after building the review. Exercise each example without a provider or a dev server.
import { openChrome, until } from '../scripts/lib/chrome.mjs';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const dir = new URL('../.dev/turn299/',import.meta.url);
mkdirSync(dir,{recursive:true});
const {cdp,evaluate:js,screenshot,close} = await openChrome();
const url = new URL((process.argv.includes('--portable')?'../.dev/':'')+'film-journey-299.review.html',import.meta.url);
const faults=[];
try {
  await cdp('Page.navigate',{url:url.href});
  await until(()=>js('document.querySelectorAll("[data-stage]").length===7'));
  await js('document.fonts.ready.then(()=>true)');
  for(const [width,height] of [[1360,900],[1090,785],[390,844]]){
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    for(const letter of 'abcdefgh'){
      await js(`showExample(${letter.charCodeAt(0)-97});document.documentElement.classList.toggle('dark',${['b','d','g'].includes(letter)}); Promise.all([...document.images].map(im=>im.decode())).then(()=>true)`);
      const check=await js(`(()=>{
        const over=[...document.querySelectorAll('#journey,#journey button,.scene span,.copy,#review,.fy-prodwrap')].filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className);
        const font=getComputedStyle(document.querySelector('h1')).fontFamily;
        return {over,font,scroll:document.querySelector('.fy-prodwrap').scrollHeight-document.querySelector('.fy-prodwrap').clientHeight}
      })()`);
      if(check.over.length||!check.font.includes('Geist')||(width===1360&&check.scroll>1))faults.push({width,letter,...check});
      if(width!==1090)await screenshot(fileURLToPath(new URL(width+'-299'+letter+'.png',dir)));
      assert.equal(await js(`(()=>{
        for(const index of [1,2,3,0]){
          choose(index);
          for(let i=0;i<7;i++){
            document.querySelector('[data-stage="'+i+'"]').click();
            document.querySelector('[data-act=detail]').click();
            if(!document.querySelector('dialog[open]')) return false;
            document.querySelector('[data-close]').click();
          }
        }
        return true;
      })()`),true);
    }
  }
  await js("showExample(1)");
  assert.equal(await js("state(2)[0]"),'done');
  assert.equal(await js("state(3)[0]"),'changed');
  await js("showExample(1);document.querySelector('[data-act=detail]').click();document.querySelector('[data-timing]').click()");
  assert.equal(await js('document.querySelector("[data-stage][aria-pressed=true]").dataset.stage'),'3');
  await js("choose(2)");
  assert.equal(await js("state(3)[0]"),'done');
  await js("document.querySelector('#guide').click();document.querySelector('[data-close]').click();document.querySelector('#next').click()");
  assert.equal(await js('document.querySelector("#example").value'),'2');
  console.log('Scope / stage / handoff checks passed. Overflow checks',faults);
  assert.deepEqual(faults,[]);
} finally {await close();}
