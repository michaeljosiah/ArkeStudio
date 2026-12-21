// Check the journey at native and compact sizes using the same browser as the Studio smoke scripts.
import { openChrome, until } from '../scripts/lib/chrome.mjs';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const dir = new URL('../.dev/turn299-v5/',import.meta.url);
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
    for(const letter of 'abcdefghijklmnopqrstvwxyz'){
      await js(`example('${letter}');document.documentElement.classList.toggle('dark',${['e','f','j','l','r','q','w'].includes(letter)}); Promise.all([...document.images].map(im=>im.decode())).then(()=>true)`);
      if('cpqrst'.includes(letter)){
        const expected={p:'.fy-rme__doc',q:'.fy-chardialog__play',r:'.fy-swstage canvas',s:'.fy-swrow__frame',t:'.fy-score__stavetext',c:'.fy-score__words'};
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
      ['take1','i'],['quote','modal'],['close','i'],['short','i'],['short','i'],['returned','j'],['compare3','j'],
      ['flag','j'],['flag','j'],['reject','j'],['keep','j'],
      ['h','h'],['take1','i'],['returned','j'],['reject','j'],['i','i'],['interrupt','k'],['status','modal'],['close','k'],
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
    // Direction: one switch under the scene's tabs. The Sheet prints, and a change made in Direct shows on it.
    await test('t','t');
    assert.equal(await js("document.querySelectorAll('#journey .tools .switch').length===1&&!document.querySelector('#journey .mini')&&[...document.querySelectorAll('[aria-label=\"Direction view\"] button')].map(b=>b.textContent.trim()).join('/')==='Read/Direct/Sound/Sheet'"),true);
    await waitFor('.fy-score__stavetext');
    assert.equal(await inside("getComputedStyle(d.querySelector('.fy-sw__toolbar')).display==='none'&&getComputedStyle(d.querySelector('.fy-sw__head')).display==='none'"),true);
    await until(()=>inside("d.querySelector('.fy-score__stavetext')?.textContent.includes('Casual')"),{what:'original note'});
    await inside("d.querySelector('.fy-score__stavetext').click()");await waitFor('.fy-score__staveedit');
    await inside("(()=>{const el=d.querySelector('.fy-score__staveedit');el.value='Hold longer.';el.blur();return true})()");
    await until(()=>js("playingFor(1)==='Hold longer.'"),{what:'Direct change'});
    await test('report','t');
    assert.equal(await js("document.querySelector('.sheet').innerText.includes('Hold longer.')&&document.querySelector('[aria-label=\"Direction view\"] .on').textContent.trim()==='Sheet'"),true);
    await screenshot(fileURLToPath(new URL(width+'-299t-sheet.png',dir)));
    await cdp('Emulation.setEmulatedMedia',{media:'print'});
    assert.equal(await js("document.querySelector('.sheet').offsetHeight>0&&document.querySelector('#review').offsetHeight===0&&document.querySelector('.tabs').offsetHeight===0"),true);
    await cdp('Emulation.setEmulatedMedia',{media:'screen'});
    await test('subview:Read','t');await waitFor('.fy-score__words');
    assert.equal(await js("!document.querySelector('.sheet')&&document.querySelector('[aria-label=\"Direction view\"] .on').textContent.trim()==='Read'"),true);
    // Storyboard: its layouts and Flow on the scene page's one switch. The Studio screen inside shows no tabs of its own.
    await test('s','s');await waitFor('.fy-swrow__frame');
    assert.equal(await inside("getComputedStyle(d.querySelector('.fy-sw__tabs')).display==='none'"),true);
    assert.equal(await js("[...document.querySelectorAll('[aria-label=\"Storyboard view\"] button')].map(b=>b.textContent.trim()+(b.classList.contains('on')?'*':'')).join('/')"),'Grid/List*/Flow');
    // Flow is on the switch only where the Studio screen inside offers it: not at phone width.
    await until(()=>js("document.querySelector('[data-do=\"board:Flow\"]').hidden==="+(width<=760)),{what:'Flow '+(width<=760?'hidden':'offered')+' at '+width});
    if(width>760){
      await test('board:Flow','s');
      await until(()=>inside("d.querySelector('.fy-sw__tab[data-on]')?.textContent==='Flow'"),{what:'Flow from the switch'});
      await test('board:List','s');
      await until(()=>inside("d.querySelector('.fy-sw__tab[data-on]')?.textContent==='Storyboard'&&!!d.querySelector('.fy-swrow__frame')"),{what:'List from the switch'});
    }
    // The frames revision 7 added: a conform shown before it applies, script findings that gate nothing, a repeated set-up.
    await js("example('w')");await test('conformOk','w');
    assert.equal(await js("conformed&&!!document.querySelector('[data-do=unconform]')"),true);
    await test('unconform','w');
    await js("example('x')");
    assert.equal(await js("document.querySelectorAll('.finding').length"),2);
    await test('leave0','x');
    assert.equal(await js("document.querySelectorAll('.finding').length===1&&!!document.querySelector('[data-do=e]')"),true);
    await js("example('y')");
    assert.equal(await js("document.querySelectorAll('.trio img').length===3&&document.querySelectorAll('.lands.long .on').length===3"),true);
    // A blockout on file rides with its take as the camera, in place of that shot's drawing; and the Stage that made it draws blocks.
    await js("example('z')");
    assert.equal(await js("document.querySelector('#journey').innerText.includes('Blockout · Shot 01 · 4s')&&document.querySelector('#journey button.primary').textContent.includes('$0.92')&&document.querySelectorAll('.refs img[src*=blockout]').length===1&&document.querySelectorAll('.refs .sketch').length===1"),true);
    // Its confirmation quotes the same request: the price with the clip, four images and the clip.
    await test('quote','modal');
    assert.equal(await js("dialog.innerText.includes('Approve and generate · $0.92')&&dialog.innerText.includes('four images, the blockout clip')&&!dialog.innerText.includes('$0.60')"),true);
    await test('close','z');
    // The frame opens from its own link, as the master and the notes link to it.
    await js("example('a');location.hash='#299z';true");
    await until(()=>js("page==='z'&&location.hash==='#299z'"),{what:'299z from its link'});
    await js("example('r')");await waitFor('.fy-swstage canvas');
    assert.equal(await js("shot===0"),true);
    // The Stage's own list names the move; below desktop width it sits beside the Stage, not inside it.
    await until(()=>inside("d.body.textContent.includes('dolly · 35 mm')"),{what:'shot 01 on the Stage, its camera pushing in'});
    // Two states the examples reach by a press: a take held out by a finding, and a balance too short to send.
    await js("example('j')");await test('flag','j');
    assert.equal(await js("document.querySelectorAll('.tells .bad').length===1&&!kept.has(1)&&!!document.querySelector('[data-do=retake]')"),true);
    if(width!==1090)await screenshot(fileURLToPath(new URL(width+'-299j-finding.png',dir)));
    await test('flag','j');
    await js("example('i')");await test('short','i');
    assert.equal(await js("document.querySelector('#journey button.primary').disabled"),true);
    if(width!==1090)await screenshot(fileURLToPath(new URL(width+'-299i-short.png',dir)));
    await test('short','i');
    await js("example('t')");
    await test('v','v');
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
