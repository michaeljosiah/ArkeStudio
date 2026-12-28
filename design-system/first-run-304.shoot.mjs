import {openChrome, until} from "../scripts/lib/chrome.mjs";
import assert from "node:assert/strict";
const dir=new URL("../.dev/first-run-304/",import.meta.url);
const {cdp,evaluate:js,screenshot,close}=await openChrome();
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const press=async label=>{
  const ok=await js(`(()=>{const button=Array.from(document.querySelectorAll('button')).find(b=>b.innerText.trim()===${JSON.stringify(label)}&&!b.disabled);if(!button)return false;button.click();return true})()`);
  assert.ok(ok,label);
  await pause(170);
};
const frame=async (id,filename=id)=>{
  if(id==="304c"){
    await js("Promise.all(Array.from(document.querySelectorAll('.fy-door__print img'),image=>image.decode())).then(()=>true)");
    await js("Promise.all(document.getAnimations().filter(a=>a.animationName==='fy-fade-up').map(a=>a.finished)).then(()=>true)");
  }
  await pause(240);
  const [actual,width,overflow,words]=await js("[document.querySelector('nav select')?.value,innerWidth,document.documentElement.scrollWidth,document.body.innerText.slice(0,120)]");
  console.log(filename,actual,width,overflow,words.replaceAll("\n"," "));
  assert.equal(actual,id);
  assert.ok(overflow<=width);
  if(id.startsWith("304"))assert.deepEqual(await js("Array.from(document.querySelectorAll('.surface,.fy-launch,.fy-launch__column,.fy-content')).filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>[el.className,el.scrollWidth,el.clientWidth])"),[]);
  await screenshot(new URL(filename+".png",dir));
};
const go=async id=>{await js(`(()=>{const picker=document.querySelector('nav select');picker.value='${id}';picker.dispatchEvent(new Event('change',{bubbles:true}))})()`);await pause(120)};
try{
  for(const width of [1200,390]){
    const suffix=width===390?"-phone":"";
    await cdp("Emulation.setDeviceMetricsOverride",{width,height:width===390?844:780,deviceScaleFactor:1,mobile:width===390});
    await cdp("Page.navigate",{url:new URL("first-run-304.html?width="+width,dir).href});
    await until(()=>js("document.querySelector('.begin')!==null"),{ms:5000,what:"Arke launch"});
    await js("document.fonts.ready.then(()=>true)");
    await frame("304a","304a"+suffix);
    await press("Start creating");
    assert.ok(await js("document.activeElement.id==='world-name' && document.querySelector('button[type=submit]').disabled"));
    await cdp("Input.insertText",{text:"My first world"});
    await frame("304b","304b"+suffix);
    await press("Create");
    await frame("304c","304c"+suffix);
    assert.equal(await js("document.querySelector('.page h1').textContent"),"My first world");
    const art=await js("Array.from(document.querySelectorAll('.fy-door__print img'),img=>[img.naturalWidth,img.naturalHeight,img.alt])");
    assert.deepEqual(art,[[880,1100,""],[760,570,""],[760,570,""]]);
    if(width>=768){
      const tops=await js("Array.from(document.querySelectorAll('.fy-door__name'),el=>Math.round(el.getBoundingClientRect().top))");
      assert.equal(new Set(tops).size,1,"the portrait and harbour prints must align");
    }
    const activate=async index=>{
      await js("document.querySelectorAll('.fy-door')["+index+"].click()");
      await pause(170);
    };
    await activate(0);
    assert.ok(await js("document.querySelector('.notice')?.textContent.includes('New character')"));
    await press("Close");
    await activate(2);
    assert.ok(await js("document.querySelector('.notice')?.textContent.includes('Production setup')"));
    await press("Close");
    await activate(1);
    assert.ok(await js("document.querySelector('.idea textarea')?.value==='' && !document.querySelector('.activity')"));
    await press("World overview");
    await press("Set up AI");
    assert.ok(await js("document.querySelectorAll('.tool input:checked').length===0"));
    await js("document.querySelector('.tool input').click()");
    await frame("304d","304d"+suffix);
    assert.ok(await js("document.querySelector('.cost').textContent.includes('5,887')"));
    await press("Set up and continue");
    await frame("304e","304e"+suffix);
    await press("Pause");
    await js("document.querySelector('textarea').focus()");
    await cdp("Input.insertText",{text:"The harbour fell silent."});
    await press("Resume");
    if(width===390){
      await until(()=>js("document.querySelector('.activity')?.innerText.includes('Ready')"),{what:"simulated verification"});
      assert.equal(await js("document.querySelector('textarea').value"),"The harbour fell silent.");
    }
    await go("304f");await frame("304f","304f"+suffix);
    await press("Choose another folder");
    assert.ok(await js("document.body.innerText.includes('D:/ArkeStudio/worlds')"));
    if(width>700){
      await press("Add story details");await frame("full");
      assert.ok(await js(`document.querySelector('input[aria-label="What this world is called"]').value==="My first world"`));
      await go("advanced");await frame("advanced");
      await go("304a");await press("Set up AI now");
      await js("document.querySelector('.tool input').click()");
      await press("Skip for now");
      assert.ok(await js("document.querySelector('#world-name') && !document.querySelector('.page [role=status]')"));
    }
  }
}finally{await close()}
