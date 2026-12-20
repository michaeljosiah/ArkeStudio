// Check the journey at native and compact sizes using the same browser as the Studio smoke scripts.
import { openChrome, until } from '../scripts/lib/chrome.mjs';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const dir = new URL('../.dev/turn299-v2/',import.meta.url);
mkdirSync(dir,{recursive:true});
const {cdp,evaluate:js,screenshot,close} = await openChrome();
const url = new URL((process.argv.includes('--portable')?'../.dev/':'')+'film-journey-299.review.html',import.meta.url);
const faults=[];
try {
  await cdp('Page.navigate',{url:url.href});
  await until(()=>js('document.querySelectorAll(".ep").length===8'));
  await js('document.fonts.ready.then(()=>true)');
  const test = async (key,expect) => {
    const actual=await js(`(()=>{
      const button = document.querySelector('dialog[open] [data-do="${key}"]')||document.querySelector('#journey [data-do="${key}"]');
      if (!button) throw Error('Missing ${key} on '+page);
      button.click();
      return dialog.open?'modal':page;
    })()`);
    assert.equal(actual,expect,key);
  };
  for(const [width,height] of [[1360,900],[1090,785],[390,844]]){
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    for(const letter of 'abcdefghijklmno'){
      await js(`example('${letter}');document.documentElement.classList.toggle('dark',${['e','f','j','l'].includes(letter)}); Promise.all([...document.images].map(im=>im.decode())).then(()=>true)`);
      const check=await js(`(()=>{
        const over=[...document.querySelectorAll('#journey,#journey button,#review,.fy-prodwrap')].filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className);
        return {over,font:getComputedStyle(document.querySelector('h1')).fontFamily};
      })()`);
      if(check.over.length||!check.font.includes('Geist')) faults.push({width,letter,...check});
      if(width!==1090)await screenshot(fileURLToPath(new URL(width+'-299'+letter+'.png',dir)));
    }
    await js(`example('a');(async()=>{const sheet=new Image();sheet.src=boards;await sheet.decode();return true})()`);
    for (const [key,page] of [
      ['m','m'],['plan','modal'],['b','b'],['c','c'],['shot1','c'],['e','e'],['l','l'],['long','l'],
      ['g','g'],['l','l'],['restore','e'],['f','f'],['shot2','c'],['g','g'],['approved','h'],
      ['take1','i'],['quote','modal'],['close','i'],['returned','j'],['compare3','j'],['accept','j'],
      ['h','h'],['take1','i'],['returned','j'],['undo','j'],['i','i'],['interrupt','k'],['status','modal'],['close','k'],
      ['a','a'],['k','k']
    ]) await test(key,page);
    assert.equal(await js("pending && kept.size===0 && settled.size===1"),true);
    assert.equal(await js("example('l');[takeStatus(0),takeStatus(1)].join('/')"),'Timing changed/Score ready');
    await test('f','f');
    assert.equal(await js("document.querySelectorAll('.board .sketch').length"),4);
    await js("example('o')");
    await test('export','modal');
    await test('close','o');
  }
  console.log('Production, episode, scene, shot and take checks passed. Layout issues',faults);
  assert.deepEqual(faults,[]);
} finally {await close();}
