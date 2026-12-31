import { useEffect, useRef, useState } from "react";
import {
  NEW_ONBOARDING, componentIsSettled, extendOnboarding, harnessModelReference,
  onboardingComponents, onboardingLocalModels, onboardingReview, onboardingWritingModels,
  onboardingWritingReadiness, modelPriceCopy, LLM_ENV_PROVIDERS, PROVIDERS, type ProviderId, type ClientState, type OnboardingPlan,
} from "@arke-studio/contracts";
import { useNavigate } from "react-router";
import { type ToolContext, CONTEXT_COPY, contextualSettingsPath } from "./tool-context.js";
import { EditorDialog } from "../components/editor-dialog.js";
import { Cpu, Mic } from "../components/icons.js";
import {
  addOnboardingTools, cancelVendorSignIn, checkOnboarding, listHarnessModels,
  refreshVendorAuth, subscribeCommandFailures, useSetup, validateProvider,
} from "../lib/store.js";
import { ProviderKeyLine } from "./settings-providers.js";
import { VendorSignInRow } from "./vendor-sign-in-row.js";
import { accounts, ToolChoice, ToolReview } from "./tool-review.js";

export function ToolSetup({ app, saved, connected, context, close, returnFocus }: {
  app: ClientState["app"]; saved: OnboardingPlan; connected: boolean; context?: ToolContext; close(): void; returnFocus(): HTMLElement | null;
}) {
  const setup = useSetup();
  const navigate = useNavigate();
  const writingContext = !context || context === "writing";
  const voiceContext = !context || context === "voice";
  const pictureContext = !context || context === "portrait" || context === "graphic";
  const [cloud, setCloud] = useState<ProviderId | "">("");
  const capability = context && CONTEXT_COPY[context].capability;
  const cloudProviders = capability ? (Object.keys(PROVIDERS) as ProviderId[]).filter(id => !PROVIDERS[id].local && PROVIDERS[id].credential === "in-app" && PROVIDERS[id].capabilities.includes(capability) && app.manifest?.models.some(model => model.provider === id && model.capability === capability)) : [];
  const [added, setAdded] = useState<OnboardingPlan>(() => ({ ...NEW_ONBOARDING, step: "done", persona: saved.persona }));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const expected = useRef<OnboardingPlan | null>(null);
  const started = useRef<string | null>(null);
  const signIn = app.vendorAuth.signIn;
  const files = setup?.components ?? [];
  const backend = app.voiceRuntime?.backend ?? "voxa";
  const voiceFiles = onboardingComponents({ ...NEW_ONBOARDING, voice: true }, files, backend);
  const mediaFiles = onboardingComponents({ ...NEW_ONBOARDING, media: true }, files);
  const suitable = app.runtime?.probes.platform === "win32" && app.runtime.probes.accelerators?.includes("cuda") &&
    app.runtime.models.some(m => ["image", "video"].includes(m.capability) && ["runs-well", "runs-slowly"].includes(m.fit ?? ""));
  const external = app.comfyui?.engine.source === "user-url" || app.comfyui?.engine.source === "user-path";
  const voice = !!app.voiceRuntime?.bundledAvailable && voiceFiles.filter(c => c.engine === "voxa").length === (backend === "pipecat" ? 3 : 2);
  const media = (suitable || external) && mediaFiles.length > 0;
  const selected = onboardingComponents(added, files, backend);
  const blocked = selected.find(c => c.state === "blocked" && c.blockedBy === "disk");
  const running = app.harnessInfo?.generation === "v2" ? "opencode" : app.harnessInfo?.generation ?? app.harness?.launchEngine;
  const local = onboardingLocalModels({ ...app, setup });
  const account = added.account ?? (saved.writing === "account" ? saved.account : null);
  const vendor = app.vendorAuth.vendors.find(v => v.id === account);
  const signedIn = vendor && !vendor.needsSignIn && vendor.connections.some(c => c.kind === "stored");
  const models = onboardingWritingModels(app, added);
  const writer = onboardingWritingReadiness(app, added);
  const hasWriter = added.writing === "account" || added.writing === "existing";
  const next = extendOnboarding(saved, added);
  const locked = pending || !connected;
  const otherSignIn = !!signIn && started.current !== signIn.vendor;
  const allowed = next && !locked && !blocked && (!added.voice || voice) && (!added.media || media) &&
    (!hasWriter || writer.ready) && (added.writing !== "local" || local.some(m => m.modelId === added.modelId));

  useEffect(() => subscribeCommandFailures(event => {
    if (event.command === "save-onboarding" && expected.current) {
      expected.current = null;
      setPending(false);
      setError(event.reason);
    } else if (event.command === "check-onboarding") setError(event.reason);
  }), []);
  useEffect(() => {
    if (expected.current && JSON.stringify(saved) === JSON.stringify(expected.current)) {
      expected.current = null;
      close();
    } else if (!connected && expected.current) {
      setPending(false);
      setError("Connection interrupted. Check your saved tools before trying again.");
    }
  }, [connected, saved, close]);
  useEffect(() => {
    if (connected && account) refreshVendorAuth();
  }, [account, connected]);
  useEffect(() => {
    if (connected && (signedIn || added.writing === "existing")) listHarnessModels();
  }, [signedIn, account, connected, added.writing]);
  const cancel = () => {
    if (started.current && connected && signIn?.vendor === started.current && !signedIn) cancelVendorSignIn();
    started.current = null;
    close();
  };
  const openSettings = (path: string) => { cancel(); navigate(path); };
  const chooseWriter = (choice: string) => {
    const provider = accounts.find(a => a.id === choice);
    const model = local.find(m => "local:" + m.modelId === choice);
    setAdded({ ...added, writing: provider ? "account" : model ? "local" : choice === "existing" ? "existing" : "none",
      harness: choice === "existing" && running ? running : "opencode", account: provider?.id ?? null, modelId: model?.modelId ?? null });
  };
  return <EditorDialog open title={context ? CONTEXT_COPY[context].title : "Advanced Setup"} width={550} panelClassName={context ? "fy-context-ai-sheet" : undefined} onClose={cancel} returnFocus={returnFocus}>
    <div className="ij fy-tool-setup">
      <p className="ij-lead">Add only what you need. Your work and existing tools stay in place.</p>
      {context && <p className="ij-note">Local tools use your hardware, storage and model licences. Cloud tools send the requested work to your chosen provider under its terms and fees. Keep both available, where supported. No automatic fallback.</p>}
      {context && app.runtime && <p className="ij-note">Detected hardware: {app.runtime.probes.memMb == null ? "memory not measured" : `${Math.round(app.runtime.probes.memMb / 1024)} GB memory`}, {app.runtime.probes.vramMb == null ? "graphics memory not measured" : `${Math.round(app.runtime.probes.vramMb / 1024)} GB graphics memory`}. Setup will recheck actual disk destinations and compatible models before accepting downloads.</p>}
      {!connected && <p role="status" className="ij-note">Reconnect to check tools. You can keep working offline.</p>}
      {writingContext && (saved.writing === "none" ? <label className="ij-field">Writing help
        <select disabled={locked || !!signIn} value={added.writing === "local" ? "local:" + added.modelId : added.account ?? added.writing}
          onChange={e => chooseWriter(e.target.value)}>
          <option value="none">No change</option>
          {running && running !== "opencode" ? <option value="existing">Use my current assistant · {running}</option> : <>
            {local.map(m => <option key={m.modelId} value={"local:" + m.modelId}>On this computer · {m.displayName}</option>)}
            {accounts.map(a => <option key={a.id} value={a.id}>{a.name} · online</option>)}
          </>}
        </select>
      </label> : <p className="ij-note">Writing help · {onboardingWritingReadiness(app, saved).detail}</p>)}
      {writingContext && saved.writing === "none" && !local.length && (!running || running === "opencode") && !account &&
        <p className="ij-note">No suitable local writer confirmed yet. Check again or keep writing manually.</p>}
      {added.writing === "local" && <p className="ij-note">{local.some(m => m.modelId === added.modelId)
        ? (app.ollama?.source === "user-url" ? "Your existing service" : "On this computer") + (app.ollama?.url ? " · " + app.ollama.url : "")
        : "This model is no longer available. Choose another writer."}</p>}
      {account && <p className="ij-note">Online writing sends requests to your chosen service and uses your account allowance. Setup sends no draft.</p>}
      {otherSignIn && <p role="status">A sign-in is already open. Finish it where you started.</p>}
      {account && connected && !signedIn && !otherSignIn && (vendor?.methods.some(m => m.kind === "oauth")
        ? <div className="fy-set ij-block"><VendorSignInRow key={account} setup vendor={{ ...vendor, methods: vendor.methods.filter(m => m.kind === "oauth") }}
          signIn={signIn} linked={false} usedForAuthoring={false} onBeginSignIn={() => { started.current = account; }} onStopWaiting={cancel} /></div>
        : <p role="status">Sign-in isn’t available yet. Check again or choose another tool.</p>)}
      {hasWriter && <>
        {models.length > 0 && (signedIn || added.writing === "existing") && <label className="ij-field">Writing model
          <select value={added.modelId ?? ""} disabled={locked} onChange={e => setAdded({ ...added, modelId: e.target.value || null })}>
            <option value="">Choose a model</option>
            {models.map(m => <option key={harnessModelReference(m)} value={harnessModelReference(m)}>{m.displayName ?? m.id}</option>)}
          </select></label>}
        <p role="status" className="ij-note">{writer.detail}</p>
      </>}
      <div className="ij-options">
        {voiceContext && !saved.voice && <ToolChoice title="Read aloud and dictate" detail={voice ? "Local speech and English dictation; production voices have their own models" : "Unavailable on this computer"}
          icon={<Mic size={20} />} checked={added.voice} disabled={locked || (!voice && !added.voice)} files={voiceFiles} catalogue={files}
          onChange={value => setAdded({ ...added, voice: value })} />}
        {pictureContext && !saved.media && <ToolChoice title="Picture and video tools" detail={media ? (external ? "Your existing service (which may be remote). Choose a recipe separately." : "Local engine. Choose a recipe separately.") : "No suitable engine detected"}
          icon={<Cpu size={20} />} checked={added.media} disabled={locked || (!media && !added.media)} files={mediaFiles} catalogue={files}
          onChange={value => setAdded({ ...added, media: value })} />}
      </div>
      {context === "writing" && <div className="ij-block">
        <p className="ij-note">The direct choices above are the supported first-run selections. For other supported writing providers or your own API key, use existing Settings; keep any existing account or local model available.</p>
        <button type="button" className="ij-button" onClick={() => openSettings("/settings/sign-in")}>Other writing sign-ins</button>
        <button type="button" className="ij-button" onClick={() => openSettings("/settings/providers")}>Provider keys</button>
      </div>}
      {(context === "portrait" || context === "graphic" || context === "voice" || context === "music") && <div className="ij-block">
        <p className="ij-note">{context === "music" ? "For local music, use the existing ACE Music runtime where supported. If you connect a cloud provider too, you can choose the available model when creating." : context === "voice" ? "For actual character voices, review the available speech models. Installing speech tools alone does not prove a production voice is ready." : "The local media engine is only the foundation. Review the specific image recipe, weights, hardware and licence before using it."}</p>
        <button type="button" className="ij-button" onClick={() => openSettings(contextualSettingsPath(context, !!app.aceMusic))}>{context === "music" ? app.aceMusic ? "Set up ACE Music locally" : "Review local music models" : context === "voice" ? "Review production voice models" : "Review local image recipes"}</button>
      </div>}
      {cloudProviders.length > 0 && <div className="ij-block fy-set">
        <label className="ij-field">Connect your own cloud provider
          <select value={cloud} disabled={locked} onChange={event => setCloud(event.target.value as ProviderId | "")}>
            <option value="">No provider selected</option>
            {cloudProviders.map(id => <option key={id} value={id}>{PROVIDERS[id].displayName}</option>)}
          </select>
        </label>
        {cloud && <>
          <p className="ij-note">When you later generate with {PROVIDERS[cloud].displayName}, task data goes to that provider. Review its terms before saving a key. Saving a key connects it now; Not now retains that explicit connection. The current catalogue lists:</p>
          <ul>{app.manifest?.models.filter(model => model.provider === cloud && model.capability === capability && model.upscale === undefined).map(model => <li key={model.id}>{model.displayName}: {modelPriceCopy(model)}</li>)}</ul>
          {(LLM_ENV_PROVIDERS as readonly string[]).includes(cloud) && <p className="ij-note">Saving this provider key may restart your writing assistant. Your editor stays open; finish any running AI work first.</p>}
          {!connected ? <p role="status">Reconnect before entering or testing a provider key.</p> : app.providers.some(provider => provider.id === cloud && provider.configured) ? <><p role="status">This provider is already connected. Existing credentials are retained. Status: {app.providers.find(provider => provider.id === cloud)?.validation ?? "not yet tested"}.</p><button type="button" className="ij-button" disabled={locked || app.providers.some(provider => provider.id === cloud && provider.validation === "testing")} onClick={() => validateProvider(cloud)}>Test connection</button></> : <ProviderKeyLine key={cloud} id={cloud} />}
        </>}
      </div>}
      {context && <p className="ij-note">No generation starts here. Existing provider connections and files are retained.</p>}
      {context && <button type="button" className="ij-button" onClick={() => openSettings("/settings/general")}>Advanced Setup in Settings</button>}
      {selected.length > 0 && <ToolReview selected={selected} components={files} advanced={!!context} />}
      {selected.some(c => c.state === "paused") && <p className="ij-note">Paused files stay paused until you choose Resume.</p>}
      {error && <p role="alert" className="ij-note">{error}</p>}
      <div className="ij-actions">
        <button type="button" className="ij-button" onClick={cancel}>{pending || (saved.voice && saved.media && saved.writing !== "none") ? "Close" : context ? "Not now" : "Cancel"}</button>
        <button type="button" className="ij-button" disabled={locked} onClick={() => {
          setError(null); checkOnboarding();
          if (account) refreshVendorAuth();
          if (hasWriter) listHarnessModels();
        }}>Check again</button>
        <button type="button" className="ij-button ij-primary" disabled={!allowed} onClick={() => {
          if (!allowed || !next || pending) return;
          setError(null); expected.current = next; setPending(true);
          addOnboardingTools(added, onboardingReview({ ...app, setup }, added));
        }}>{pending ? "Saving…" : selected.some(c => !componentIsSettled(c.state)) ? "Set up selected tools" : "Add tools"}</button>
      </div>
    </div>
  </EditorDialog>;
}
