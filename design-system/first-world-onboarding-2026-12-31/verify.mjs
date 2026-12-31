// Smoke the approved design in isolated headless Chrome. This is not a product test.
import {openChrome, until} from '../../scripts/lib/chrome.mjs';
import assert from 'node:assert/strict';
const dir=new URL('./',import.meta.url);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const {cdp,evaluate:js,close}=await openChrome({args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost']});
const visible="b=>{const r=b.getBoundingClientRect();return r.width>0&&r.height>0&&!b.disabled&&getComputedStyle(b).visibility!=='hidden'}";
const findButton=(label)=>`[...document.querySelectorAll('button')].filter(${visible}).find(b=>b.innerText.trim()===${JSON.stringify(label)}||b.getAttribute('aria-label')===${JSON.stringify(label)})`;
const press=async label=>{assert.ok(await js(`(()=>{const b=${findButton(label)};if(!b)return false;b.click();return true})()`),`button ${label}`);await wait(200);};
const present=async str=>assert.ok((await js('document.body.innerText')).includes(str),str);
try {
 await cdp('Network.enable');
 await cdp('Network.setBlockedURLs',{urls:['http://*','https://*']});
 for(const width of [1440,768,390]){
   await cdp('Emulation.setDeviceMetricsOverride',{width,height:width===390?844:1000,deviceScaleFactor:1,mobile:false});
   await cdp('Page.navigate',{url:new URL('index.html?review='+width,dir).href});
   await until(()=>js(`Boolean(${findButton('Start creating')})`),{ms:8000,what:'welcome'});
   await press('Start creating');
   assert.ok(await js(`(()=>{const b=[...document.querySelectorAll('button')].find(e=>e.innerText.trim()==='Create');return b?.disabled})()`),'Create disabled before naming');
   const name=`The Glass Tide ${width}`;
   assert.ok(await js(`(()=>{const i=document.querySelector('input[type=text],input:not([type])');if(!i)return false;i.focus();return true})()`));
   await cdp('Input.insertText',{text:name});
   await press('Create');
   await until(()=>js(`document.body.innerText.includes(${JSON.stringify(name)})&&document.body.innerText.includes('Start writing')`),{ms:5000,what:'confirmed first overview'});
   await present('Overview'); await present('Canon'); await present('Productions');
   for(const tab of ['Overview','Art direction','Cast','Bible','Canon','World Chat','Artifacts','Productions','Guide']) await present(tab);
   assert.equal(await js('document.documentElement.scrollWidth'),width);
   await press('Write: Start writing');
   await present('AI writing help is available');
   const editor=await js(`(()=>{const t=document.querySelector('textarea');return !!t&&!t.value&&document.activeElement===t})()`);assert.ok(editor,'empty Bible is focused before any setup');
   await cdp('Input.insertText',{text:'A city floats over the midnight sea.'});
   await wait(400);
   await press('Keep writing');
   assert.ok(await js(`!document.body.innerText.includes('AI writing help is available')&&!!(${findButton('AI tools')})`));
   await press('Overview'); await press('Bible');
   assert.ok(await js(`!document.body.innerText.includes('AI writing help is available')&&!!(${findButton('AI tools')})`),'dismissal survives navigation');
   await js("(()=>{const t=document.querySelector('textarea');t.focus();t.setSelectionRange(7,7)})()");
   await press('AI tools'); await press('Set up writing help'); await present('On this computer');await present('Your own provider');await present('Both');await present('No downloads selected');
   await press('Not now');
   assert.deepEqual(await js("(()=>{const t=document.querySelector('textarea');return [t.value,document.activeElement===t,t.selectionStart,t.selectionEnd]})()"),['A city floats over the midnight sea.',true,7,7]);
   await cdp('Input.insertText',{text:'quiet '});
   assert.equal(await js("document.querySelector('textarea').value"),'A city quiet floats over the midnight sea.');
   await press('States');
   const states=await js(`(()=>{const sel=[...document.querySelectorAll('select')].find(s=>[...s.options].some(o=>o.value==='both')&&[...s.options].some(o=>o.value==='down'));if(!sel)return false;Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(sel,'both');sel.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);assert.ok(states);
   await wait(300);await press('States');await press('AI tools');await present('Tighten');await present('Expand');await present('Critique');
   await press('AI tools');
   await press('Cast'); await press('New character');
   await js(`document.querySelector('input[aria-label="Their name"]').focus()`);
   await cdp('Input.insertText',{text:'Ari'});
   await js(`document.querySelector('textarea[aria-label="Who are they, and what do they want?"]').focus()`);
   await cdp('Input.insertText',{text:'A keeper of the tides.'});
   await press('Create as sketch'); await present('AI can draw a portrait');
   await press('Productions'); await press('New production');
   const pressContains=async label=>{assert.ok(await js(`(()=>{const b=[...document.querySelectorAll('button')].filter(${visible}).find(b=>b.innerText.includes(${JSON.stringify(label)}));if(!b)return false;b.click();return true})()`),label);await wait(200)};
   await pressContains('Tell a story'); await pressContains('Audio drama');await present('AI can read your scripts aloud');
   await pressContains('Graphic novel'); await present('AI can draw your pages and panels');
   assert.equal(await js('document.documentElement.scrollWidth'),width);
   console.log(`${width}: healthy manual creation, nine tabs, inline writing prompt, persistent dismissal, exact caret/draft cancellation, demo configured controls and contextual character/production invitations validated`);
   const frames=['304a','304b','304c','304d','304e','ai','304f','adv','ref'];
   for(let i=0;i<frames.length;i++){
     const id=`305${String.fromCharCode(97+i)}`;
     await cdp('Page.navigate',{url:new URL(`index.html?test=${width}-${id}#${id}`,dir).href});
     await until(()=>js(`document.querySelector('select[aria-label="Frame"]')?.value===${JSON.stringify(frames[i])}`),{ms:7000,what:`${id} deep link`});
     assert.equal(await js('document.documentElement.scrollWidth'),width,`no root overflow ${id}`);
     await js("Promise.all([...document.images].map(im=>im.decode().catch(()=>null))).then(()=>true)");
     assert.deepEqual(await js("[...document.images].filter(im=>im.src&&!im.complete||im.complete&&!im.naturalWidth).map(im=>im.src)"),[],`resolved images ${id}`);
     const outside=await js("performance.getEntriesByType('resource').map(r=>r.name).filter(n=>/^https?:/.test(n))");assert.deepEqual(outside,[],`no external requests ${id}`);
   }
   console.log(`${width}: all nine master deep-linked frames loaded without missing images or external requests`);
 }
}finally{await close()}

