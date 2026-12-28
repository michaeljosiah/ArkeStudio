// Bundled from packages/client/src by first-run-304.mjs. All state dies with the page.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { NEW_ONBOARDING } from "@arke-studio/contracts";
import { LaunchFrame } from "./screens/launch.js";
import { NewWorldScreen } from "./screens/new-world.js";
import { OnboardingScreen } from "./screens/onboarding.js";
import { Button, Input } from "./components/ui.js";
import { ArrowRight, Book, Check, ChevronLeft, Cpu, Folder, Laptop, Mic, Sparkle, Upload } from "./components/icons.js";
import { __setBridgeForTest, __setStateForTest } from "./lib/store.js";
import { FIXTURE_STATE } from "../test/fixture-state.js";

const names = {
  "304a": "Welcome", "304b": "Empty Worlds", "304c": "First save",
  "304d": "Optional tools", "304e": "While you work", "304f": "Folder unavailable",
  "advanced": "Existing advanced setup", "full": "Existing creator",
};
const example = "My first world";
declare const firstStepArt: string[];
const choices = [
  { key:"write", title:"Writing help on this computer", detail:"Local writer and its runtime", mb:5887, Icon:Laptop },
  { key:"voice", title:"Read aloud and dictate", detail:"Speech and English dictation", mb:541, Icon:Mic },
  { key:"media", title:"Picture and video tools", detail:"Engine only. Choose a recipe before generating.", mb:2055, Icon:Cpu },
];
function frame() { const id=location.hash.slice(1); return Object.hasOwn(names,id) ? id : "304a"; }
const state = structuredClone(FIXTURE_STATE);
state.app.version = null;
state.app.onboarding = {plan:{...NEW_ONBOARDING,persona:"advanced",step:"assistant"},workspace:{path:"C:/ArkeStudio",ready:true,detail:null},localModel:null};
state.app.harness = {engine:"opencode",harnesses:[]};
state.worlds = []; state.world = null;
__setStateForTest(state);
__setBridgeForTest({send(raw) {
  const msg = JSON.parse(raw);
  if (msg.kind==="save-onboarding") {
    state.app.onboarding.plan = msg.plan;
    queueMicrotask(()=>{ __setStateForTest(structuredClone(state)); if(msg.action!=="save") location.hash="304b"; });
  }
  if(msg.kind==="create-world") window.dispatchEvent(new CustomEvent("review-create",{detail:msg.name}));
}});
function Demo(){
  const [id,setId]=useState(frame);
  const [name,rename]=useState(["304c","304e"].includes(frame())?example:"");
  const [note,show]=useState("");
  const [folder,choose]=useState("C:/ArkeStudio");
  const [from,origin]=useState("304a");
  const [tools,select]=useState(frame()==="304e"?["write"]:[]);
  const [accepted,accept]=useState(tools);
  const [progress,update]=useState("Downloading");
  const [scene,edit]=useState("");
  const total=choices.filter(c=>tools.includes(c.key)).reduce((sum,c)=>sum+c.mb,0);
  const go=next=>{show("");location.hash=next};
  const setup=()=>{origin(id);select(accepted);go("304d")};
  useEffect(()=>{
    const change=()=>{ setId(frame());show(""); };
    const saved=e=>{rename(e.detail);go("304c")};
    window.addEventListener("hashchange",change);window.addEventListener("review-create",saved);
    return ()=>{window.removeEventListener("hashchange",change);window.removeEventListener("review-create",saved)};
  },[]);
  useEffect(()=>{
    if(id==="304b") document.querySelector("#world-name")?.focus();
    if(accepted.length&&["304e","304b","304c"].includes(id)&&["Downloading","Checking"].includes(progress)) {
      const t=setTimeout(()=>update(progress==="Downloading"?"Checking":"Ready"),progress==="Downloading"?7000:3000);
      return ()=>clearTimeout(t);
    }
  },[id,progress,accepted]);
  useEffect(()=>{window.reviewTitle=name},[name]);
  const back=(label,next)=><button className="plain" onClick={()=>go(next)}><ChevronLeft size={16}/>{label}</button>;
  const start=<button className="ij-button ij-primary begin" onClick={()=>go("304b")}>Start creating <ArrowRight size={18}/></button>;
  const handoff=(title,detail)=>show(title+" · "+detail);
  const bar=<header className="library"><strong>Arke Studio</strong><button className="plain" onClick={setup}><Sparkle size={16}/> Set up AI</button></header>;
  // Keep the same print, caption and action as the production picker (turns 113 and 166).
  const next=(index,eyebrow,title,body,link,action)=>(
    <button className={"fy-door fy-door--"+index} type="button" onClick={action}>
      <span className="fy-door__print"><img src={firstStepArt[index]} alt="" aria-hidden="true"/></span>
      <span className="fy-door__pad">
        <span className="fy-mono" style={{letterSpacing:"0.14em"}}>{eyebrow}</span>
        <span className="fy-door__name">{title}</span>
        <span className="fy-door__body">{body}</span>
        <span className="fy-door__go">{link} →</span>
      </span>
    </button>
  );
  const destination=accepted.map(k=>choices.find(c=>c.key===k).title).join(" · ");
  return <div className="turn304">
    <nav aria-label="Design review">
      <span>304 · Design preview</span>
      <select aria-label="Preview screen" value={id} onChange={e=>{
        const to=e.target.value;
        if(to==="304a"||to==="304b"){rename("");edit("");choose("C:/ArkeStudio");select([]);accept([])}
        if(to==="304c"||to==="304e")rename(example);
        if(to==="304d"){select([]);accept([]);origin("304a")}
        if(to==="304e"){select(["write"]);accept(["write"]);update("Downloading")}
        go(to);
      }}>{Object.entries(names).map(([key,v])=><option key={key} value={key}>{key.startsWith("304")?key+" · ":""}{v}</option>)}</select>
      <span>Simulation only · No files or charges</span>
    </nav>
    <main className="surface" key={id}>
    {id==="advanced" ? <OnboardingScreen/> : id==="full" ? <NewWorldScreen/> :
    ["304a","304d","304f"].includes(id)?<div className="ij fy-onboarding"><LaunchFrame><div className="ij-content">
      {id==="304a"?<>
        <h2 className="welcome">Welcome to Arke Studio</h2>
        <p className="ij-lead">Build your first world on this computer. You can start without an account or any extra downloads.</p>
        {start}
        <div className="secondary"><button className="plain" onClick={setup}>Set up AI now</button><button className="plain" onClick={()=>go("advanced")}>Advanced setup</button></div>
        <div className="folder"><Folder size={17}/><span>{folder}</span><button className="plain" onClick={()=>choose(folder.startsWith("C")?"D:/ArkeStudio":"C:/ArkeStudio")}>Change folder</button></div>
      </>:id==="304f"?<>
        <div className="ij-step">YOUR ARKE FOLDER</div>
        <h2>Choose a folder where Arke can save.</h2>
        <p className="ij-lead" role="alert">This account can’t write to {folder}. Your existing files are unchanged.</p>
        <div className="ij-actions"><button className="ij-button" onClick={()=>show("Still read-only. Choose another folder to continue.")}>Check again</button><button className="ij-button ij-primary" onClick={()=>{choose("D:/ArkeStudio");go("304b")}}>Choose another folder</button></div>
      </>:<>
        <div className="ij-step">OPTIONAL TOOLS</div><h2>What would you like to do?</h2>
        <p className="ij-lead">Choose only what you need. You can add more while you work.</p>
        {choices.map(({key,Icon,title,detail,mb})=><label className="tool" key={key}>
          <input type="checkbox" checked={tools.includes(key)} onChange={()=>select(tools.includes(key)?tools.filter(k=>k!==key):[...tools,key])}/>
          <Icon size={20}/><span><strong>{title}</strong><small>{detail}</small></span><span>{mb.toLocaleString("en-US")} MB</span>
        </label>)}
        <p className="cost" aria-live="polite">{total?total.toLocaleString("en-US")+" MB to download":"No downloads selected"} · {folder}</p>
        <details><summary>Storage and alternatives</summary>
          <p>Example PC · 48 GB free. Final installed size and peak setup space unmeasured.</p>
          <button className="plain" onClick={()=>handoff("Account sign-in","Continue with ChatGPT or GitHub Copilot in Arke. Signing in needs your permission and uses your plan’s allowance when you write.")}>Use an online writing account</button>
          <button className="plain" onClick={()=>go("advanced")}>Advanced setup</button>
        </details>
        <div className="ij-actions"><button className="ij-button" onClick={()=>{select(accepted);go(from==="304a"?"304b":from)}}>Skip for now</button>
        <button className="ij-button ij-primary" disabled={!total} onClick={()=>{accept(tools);update("Downloading");go(["304c","304e"].includes(from)?"304e":"304b")}}>Set up and continue</button></div>
      </>}
    </div></LaunchFrame></div>:<div className="fy-app fy-home-welcome">
      {bar}
      <div className="fy-content"><div className={id==="304c"?"page first-save":"page"}>
        {id==="304b"?<>
          <div className="fy-hero__eyebrow">WORLDS</div>
          <h1 className="fy-hero__title">Your first world starts here.</h1>
          <p className="lede">A world keeps your characters, stories and productions together.</p>
          <div className="pair">
            <form onSubmit={e=>{e.preventDefault();if(name.trim()){rename(name.trim());go("304c")}}}>
              <label htmlFor="world-name">Name your world</label>
              <Input id="world-name" required placeholder="World name" value={name} onChange={e=>rename(e.target.value)}/>
              <small><Folder size={15}/> {folder}/worlds</small>
              <div className="line"><button type="button" className="plain" onClick={()=>go("full")}>Add story details</button><Button variant="primary" type="submit" disabled={!name.trim()}>Create <ArrowRight size={16}/></Button></div>
            </form>
            <aside><Sparkle size={23}/><h2>The Undersong</h2><p>Explore a sample world with a cast and a story already in progress.</p><Button onClick={()=>handoff("The Undersong","The included sample opens as an editable copy. Downloadable editions show size and ask first.")}>Explore sample world</Button></aside>
          </div>
          <div className="line extras"><Button variant="ghost" onClick={()=>handoff("Import a world","Arke opens its existing folder chooser and validates the world before import.")}><Upload size={17}/>Import a world</Button><Button variant="ghost" onClick={()=>handoff("Open publication","Continue to your publication library.")}><Book size={17}/>Open publication</Button></div>
          {accepted.length>0&&<small role="status">{progress} · {destination}</small>}
        </>:<>
          <div className="fy-hero__eyebrow">WORLD OVERVIEW</div>
          <h1 className="fy-hero__title">{name||example}</h1>
          <p className="saved"><Check size={17}/> Saved on this computer · {folder}/worlds</p>
          {id==="304e"?<>
            {accepted.length>0&&<div className="activity" role="status"><strong>{progress} · {destination}</strong>
              {progress==="Downloading"&&<Button onClick={()=>update("Paused")}>Pause</Button>}
              {progress==="Paused"&&<Button onClick={()=>update("Downloading")}>Resume</Button>}
              {progress==="Checking"&&<small>Checking the selected tools on this computer.</small>}
              {progress==="Ready"&&accepted.includes("media")&&<small>Media engine installed. Choose a recipe before generating.</small>}
            </div>}
            <label className="idea">First scene<textarea placeholder="What happens first?" value={scene} onChange={e=>edit(e.target.value)}/></label>
            {back("World overview","304c")}
          </>:<>
            {accepted.length>0&&<small role="status">{progress} · {destination}</small>}
            <h2 className="question">Where would you like to begin?</h2>
            <div className="fy-production-doors">
              {next(0,"CAST","Add a character","Describe someone in a sentence.","Begin with a name",()=>handoff("New character","Continue to the character form to create a sketch in your own words."))}
              {next(1,"WRITE","Start writing","Capture an idea or draft a scene.","Open a blank page",()=>go("304e"))}
              {next(2,"MAKE","Start a production","Create a film, book, album or audio drama.","Choose a format",()=>handoff("Production setup","Continue to the full production picker. You choose the format and scope."))}
            </div>
            <button className="plain" onClick={()=>handoff("World overview","Continue in the normal world overview with the first-use prompt dismissed.")}>Explore on my own</button>
          </>}
        </>}
      </div></div>
    </div>}
    {note&&<div className="notice" role="status"><span>{note}</span><Button onClick={()=>show("")}>Close</Button></div>}
    </main>
  </div>;
}
createRoot(document.getElementById("root")).render(<MemoryRouter><Demo/></MemoryRouter>);
