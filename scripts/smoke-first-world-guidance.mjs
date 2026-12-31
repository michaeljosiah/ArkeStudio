import assert from "node:assert/strict";
import { mkdtemp, cp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildClientPage, servePage } from "./lib/client-page.mjs";
import { openChrome, until } from "./lib/chrome.mjs";

// Turn 305c: render the production World route in an isolated, synthetic local profile.
const dir = await mkdtemp(join(tmpdir(), "arke-first-world-guide-"));
const main = await readFile(new URL("../packages/client/src/main.tsx", import.meta.url), "utf8");
const styles = [...main.matchAll(/^import "([^"]+\.css)";/gm)].map(m => m[0]).join("\n");
await cp(new URL("../packages/client/public/doors", import.meta.url), join(dir, "doors"), { recursive: true });
await buildClientPage(dir, `
import React from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useNavigate } from "react-router";
import { App } from "./App";
import { __setBridgeForTest, __setStateForTest } from "./lib/store";
import { FIXTURE_STATE } from "../test/fixture-state";
${styles}
const state=structuredClone(FIXTURE_STATE), world=state.world, id=world.meta.worldId;
state.app.appearance.theme="dark"; world.meta.name="The Glass Tide"; world.meta.logline=""; world.proposals=[];
const populated=structuredClone(world); world.sheets=[]; world.bible.text=""; world.bible.present=false; world.productions=[];
const bridge={connect(){},send(){},subscribe(){return ()=>{};},coordinatorHttpBase:()=>location.origin};
window.arke=bridge; __setBridgeForTest(bridge); __setStateForTest(state);
function Navigation(){window.go=useNavigate();return null;}
window.progress=i=>{const next=structuredClone(state);next.world.sheets=populated.sheets;if(i>1)next.world.bible=populated.bible;if(i>2)next.world.productions=populated.productions;__setStateForTest(next);};
window.worldPath="/w/"+id;
createRoot(document.getElementById("root")).render(<MemoryRouter initialEntries={[{pathname:window.worldPath,state:{firstWorldId:id}}]}><Navigation/><App/></MemoryRouter>);
`);
const page = await servePage(dir);
const chrome = await openChrome({args:["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"]});
try {
  for (const width of [1440, 768, 390]) {
    await chrome.cdp("Emulation.setDeviceMetricsOverride", { width, height: 960, deviceScaleFactor: 1, mobile: false });
    await chrome.cdp("Emulation.setEmulatedMedia", { features: [{name:"prefers-reduced-motion",value:"reduce"}] });
    await chrome.cdp("Page.navigate", {url:page.origin});
    await until(() => chrome.evaluate(`document.querySelectorAll('.fy-first-save__step').length===3`), {ms:60000,what:"confirmed first-save guide"}).catch(async e=>{console.log(await chrome.evaluate(`({url:location.href,body:document.body.innerText,ready:document.readyState,go:typeof window.go,resources:performance.getEntriesByType("resource").map(x=>[x.name,x.responseStatus])})`));throw e;});
    await until(() => chrome.evaluate(`Array.from(document.querySelectorAll('.fy-first-save__step img')).every(x=>x.complete&&x.naturalWidth>0)`));
    if(process.argv.includes("--screenshots")){await chrome.screenshot(join(dir,`${width}.png`));console.log(join(dir,`${width}.png`));}
    const measure = await chrome.evaluate(`(() => {const steps=[...document.querySelectorAll('.fy-first-save__step')];return {tabs:[...document.querySelectorAll('nav[aria-label="World"] a')].map(x=>x.textContent.trim()),overflow:steps.some(x=>x.scrollWidth>x.clientWidth+1||x.getBoundingClientRect().right>innerWidth+1),heights:steps.map(x=>x.getBoundingClientRect().height)};})()`);
    assert.deepEqual(measure.tabs,["Overview","Art direction","Cast","Bible","Canon","World Chat","Artifacts","Productions","Guide"]);
    assert.equal(measure.overflow,false); assert.ok(measure.heights.every(h=>h<180));
    assert.equal(await chrome.evaluate(`(()=>{const b=document.querySelector('.fy-first-save__step button');b.focus();return document.activeElement===b&&b.tabIndex===0})()`),true);
    await chrome.evaluate(`document.querySelector('.fy-first-save__step button').click()`);
    await until(() => chrome.evaluate(`document.querySelector('.fy-first-save')===null`));
    await chrome.evaluate(`document.querySelector('nav[aria-label="World"] a').click()`);
    await until(() => chrome.evaluate(`document.querySelectorAll('.fy-first-save__step').length===3`));
    await chrome.evaluate(`window.progress(1)`);
    await until(() => chrome.evaluate(`document.querySelector('.fy-first-save').textContent.includes('Completed')`));
    await chrome.evaluate(`window.progress(3)`);
    await until(() => chrome.evaluate(`document.querySelector('.fy-first-save')===null`));
    await chrome.evaluate(`window.go("/worlds")`);
    await until(() => chrome.evaluate(`document.querySelector('[data-screen="world-picker"]')!==null`));
    await chrome.evaluate(`window.go(window.worldPath)`);
    await until(() => chrome.evaluate(`document.querySelector('[data-screen="world-overview"]')!==null`));
    assert.equal(await chrome.evaluate(`document.querySelector('.fy-first-save')===null`),true);
    console.log(width+' px: nine tabs, three compact illustrated steps, no clipped content, progress and completion verified.');
  }
} finally { await chrome.close(); await page.close(); }
