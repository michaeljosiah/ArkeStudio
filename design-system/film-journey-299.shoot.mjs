// Check the journey at native and compact sizes using the same browser as the Studio smoke scripts.
import { openChrome, until } from '../scripts/lib/chrome.mjs';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const dir = new URL('../.dev/turn299-v4/',import.meta.url);
mkdirSync(dir,{recursive:true});
const {cdp,evaluate:js,screenshot,close} = await openChrome({args:['--enable-unsafe-swiftshader']});
const url = new URL((process.argv.includes('--portable')?'../.dev/':'')+'film-journey-299.review.html',import.meta.url);
const faults=[];
try {
  await cdp('Page.navigate',{url:url.href});
  const inside=expr=>js("(()=>{const d=document.querySelector('#studio')?.contentDocument;return !!d&&("+expr+")})()");
  const waitFor=async selector=>until(()=>inside("!!d.querySelector("+JSON.stringify(selector)+")"),{what:selector});
  await waitFor('.fy-rme__doc');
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
    for(const letter of 'abcdefghijklmnopqrstuv'){
      await js(`example('${letter}');document.documentElement.classList.toggle('dark',${['e','f','j','l','r','q','u'].includes(letter)}); Promise.all([...document.images].map(im=>im.decode())).then(()=>true)`);
      if('cpqrst'.includes(letter)){
        const expected={p:'.fy-rme__doc',q:'.fy-chardialog__play',r:'.fy-swstage canvas',s:'.fy-swrow__frame',t:'.fy-score__stavetext',c:'.fy-score__stavetext'};
        await waitFor(expected[letter]);
        if(letter==='s')assert.equal(await inside("d.body.innerText.includes('4 of 4 frames ready')"),true);
        if(letter==='t')assert.equal(await inside("d.body.innerText.includes('16 s')"),true);
        if(letter==='q'){
          await inside("d.querySelector('[aria-label^=\\\"Generate a line\\\"]').click()");
          await waitFor('.fy-linedoor');
          assert.equal(await inside("d.querySelector('.fy-linedoor').clientWidth>230"),true);
        }
      }
      const check=await js(`(()=>{
        const over=[...document.querySelectorAll('#journey,#journey button,#review,.fy-prodwrap')].filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className);
        return {over,font:getComputedStyle(document.querySelector('h1')).fontFamily};
      })()`);
      if(check.over.length||!check.font.includes('Geist')) faults.push({width,letter,...check});
      if(width!==1090)await screenshot(fileURLToPath(new URL(width+'-299'+letter+'.png',dir)));
    }
    await js(`example('a');(async()=>{const sheet=new Image();sheet.src=boards;await sheet.decode();return true})()`);
    for (const [key,page] of [
      ['m','m'],['plan','modal'],['b','b'],['t','t'],['q','q'],['audition','q'],['generate:1','modal'],['compareReads','modal'],['keepAlternate','l'],
      ['g','g'],['l','l'],['restore','e'],['s','s'],['select:2','s'],['g','g'],['approved','h'],
      ['take1','i'],['quote','modal'],['close','i'],['returned','j'],['compare3','j'],['accept','j'],
      ['h','h'],['take1','i'],['returned','j'],['undo','j'],['i','i'],['interrupt','k'],['status','modal'],['close','k'],
      ['a','a'],['k','k']
    ]) await test(key,page);
    assert.equal(await js("pending && kept.size===0 && settled.size===1"),true);
    assert.equal(await js("example('l');[takeStatus(0),takeStatus(1)].join('/')"),'Timing changed/Score ready');
    await js("example('f')");
    assert.equal(await js("document.querySelectorAll('.board .sketch').length"),4);
    await js("example('p')");await waitFor('.fy-rme__doc');
    await inside("d.querySelectorAll('.fy-rme__doc')[3].focus()");
    await cdp('Input.insertText',{text:'Please. '});
    await until(()=>js("draft[1][1].includes('Please.')"),{what:'screenplay edit'});
    assert.equal(await js("needsReview(0)&&!needsReview(1)"),true);
    await test('mode:Compare','p');await test('restoreScript','p');
    await test('q','q');await test('audition','q');await test('play:1','q');
    assert.equal(await js("new Promise(resolve=>{const p=previewPlayer;setTimeout(()=>resolve(p.currentTime>0&&Math.abs(p.duration-1.2)<.01),400)})"),true);
    await test('stop','q');await test('r','r');
    await waitFor('.fy-swstage canvas');
    assert.equal(await inside("d.body.innerText.includes('Quick layout')&&d.body.innerText.includes('Build with Arke')"),true);
    await test('t','t');await test('u','u');
    await js("document.querySelector('#jsonText').value='{'");await test('validate','u');
    assert.equal(await js("!!document.querySelector('#jsonError').textContent"),true);
    await test('tryEdit','u');await test('validate','modal');await test('applyJson','t');
    await until(()=>inside("d.querySelector('.fy-score__stavetext')?.textContent.includes('Wait a beat')"),{what:'applied JSON in Direct'});
    await test('report','t');
    assert.equal(await js("document.querySelector('.sheet').innerText.includes('Wait a beat')"),true);
    await screenshot(fileURLToPath(new URL(width+'-299t-report.png',dir)));
    await cdp('Emulation.setEmulatedMedia',{media:'print'});
    assert.equal(await js("document.querySelector('.sheet').offsetHeight>0&&document.querySelector('#review').offsetHeight===0&&document.querySelector('.tabs').offsetHeight===0"),true);
    await cdp('Emulation.setEmulatedMedia',{media:'screen'});
    await test('u','u');await test('mode:Request','u');
    assert.equal(await js("document.querySelector('#jsonText').readOnly&&document.querySelector('#jsonText').value.includes('Wait a beat')"),true);
    await test('mode:Authored','u');await test('undoJson','u');await test('tryEdit','u');await test('normal','t');
    await until(()=>inside("d.querySelector('.fy-score__stavetext')?.textContent.includes('Casual')"),{what:'original note'});
    await inside("d.querySelector('.fy-score__stavetext').click()");await waitFor('.fy-score__staveedit');
    await inside("(()=>{const el=d.querySelector('.fy-score__staveedit');el.value='Hold longer.';el.blur();return true})()");
    await until(()=>js("playingFor(1)==='Hold longer.'"),{what:'Direct change'});
    await test('u','u');await test('validate','u');
    assert.equal(await js("document.querySelector('#jsonError').textContent.includes('Direction changed')"),true);
    await test('normal','t');await test('v','v');
    await test('select:3','v');await test('shotPage','r');await waitFor('[data-testid="shot-page"]');
    await test('v','v');await test('previewScene','s');await waitFor('.fy-sw__tabs');
    assert.equal(await inside("d.querySelector('.fy-sw__tab[data-on]').textContent==='Preview'"),true);
    await test('s','s');await test('r','r');
    await waitFor('.fy-swstage canvas');assert.equal(await js("shot===3&&studioReview.selected===3"),true);
    await js("example('o')");
    await test('export','modal');
    await test('close','o');
  }
  console.log('Production, episode, scene, shot and take checks passed. Layout issues',faults);
  assert.deepEqual(faults,[]);
} finally {await close();}
