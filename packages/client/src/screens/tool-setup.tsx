import { useEffect, useRef, useState } from "react";
import {
  NEW_ONBOARDING, componentIsSettled, extendOnboarding, harnessModelReference,
  onboardingComponents, onboardingLocalModels, onboardingReview, onboardingWritingModels,
  onboardingWritingReadiness, type ClientState, type OnboardingPlan,
} from "@arke-studio/contracts";
import { EditorDialog } from "../components/editor-dialog.js";
import { Cpu, Mic } from "../components/icons.js";
import { isRemoteSession } from "../lib/remote-session.js";
import {
  addOnboardingTools, cancelVendorSignIn, checkOnboarding, listHarnessModels,
  refreshVendorAuth, subscribeCommandFailures, useConnection, useSetup, useStoreSelector,
} from "../lib/store.js";
import { VendorSignInRow } from "./settings.js";
import { accounts, ToolChoice, ToolReview } from "./tool-review.js";

/** Turn 304d. A local draft over the current screen. No navigation, first-run saves,
 * restart, generation or global cancellation on opening or dismissing the sheet. */
export function ToolSetupButton() {
  const app = useStoreSelector(store => store.state?.app);
  const [open, setOpen] = useState(false);
  const connected = useConnection() === "open";
  const field = useRef<HTMLElement | null>(null);
  const plan = app?.onboarding?.plan;
  if (!app || isRemoteSession() || plan?.step !== "done" || !plan.persona) return null;
  return <>
    <button type="button" className="fy-set__link fy-tool-open" aria-haspopup="dialog"
      onPointerDown={() => {
        const active = document.activeElement;
        field.current = active instanceof HTMLElement && active.matches("textarea, input, [contenteditable=true]") ? active : null;
      }}
      onClick={event => {
        if (event.detail === 0) field.current = null;
        setOpen(true);
        if (connected) checkOnboarding();
      }}>Set up tools</button>
    {open && <ToolSetup app={app} saved={plan} connected={connected} close={() => setOpen(false)}
      returnFocus={() => field.current?.isConnected ? field.current : null} />}
  </>;
}

function ToolSetup({ app, saved, connected, close, returnFocus }: {
  app: ClientState["app"]; saved: OnboardingPlan; connected: boolean; close(): void; returnFocus(): HTMLElement | null;
}) {
  const setup = useSetup();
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
  const chooseWriter = (choice: string) => {
    const provider = accounts.find(a => a.id === choice);
    const model = local.find(m => "local:" + m.modelId === choice);
    setAdded({ ...added, writing: provider ? "account" : model ? "local" : choice === "existing" ? "existing" : "none",
      harness: choice === "existing" && running ? running : "opencode", account: provider?.id ?? null, modelId: model?.modelId ?? null });
  };
  return <EditorDialog open title="Set up tools" width={550} onClose={cancel} returnFocus={returnFocus}>
    <div className="ij fy-tool-setup">
      <p className="ij-lead">Choose what to add. Your current work stays open and your existing tools stay in place.</p>
      {!connected && <p role="status" className="ij-note">Reconnect to check tools. You can keep working offline.</p>}
      {saved.writing === "none" ? <label className="ij-field">Writing help
        <select disabled={locked || !!signIn} value={added.writing === "local" ? "local:" + added.modelId : added.account ?? added.writing}
          onChange={e => chooseWriter(e.target.value)}>
          <option value="none">No change</option>
          {running && running !== "opencode" ? <option value="existing">Use my current assistant · {running}</option> : <>
            {local.map(m => <option key={m.modelId} value={"local:" + m.modelId}>On this computer · {m.displayName}</option>)}
            {accounts.map(a => <option key={a.id} value={a.id}>{a.name} · online</option>)}
          </>}
        </select>
      </label> : <p className="ij-note">Writing help · {onboardingWritingReadiness(app, saved).detail}</p>}
      {saved.writing === "none" && !local.length && (!running || running === "opencode") && !account &&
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
        {!saved.voice && <ToolChoice title="Read aloud and dictate" detail={voice ? "Speech and English dictation" : "Unavailable on this computer"}
          icon={<Mic size={20} />} checked={added.voice} disabled={locked || (!voice && !added.voice)} files={voiceFiles} catalogue={files}
          onChange={value => setAdded({ ...added, voice: value })} />}
        {!saved.media && <ToolChoice title="Picture and video tools" detail={media ? (external ? "Your existing service. Choose a recipe separately." : "Local engine. Choose a recipe separately.") : "No suitable engine detected"}
          icon={<Cpu size={20} />} checked={added.media} disabled={locked || (!media && !added.media)} files={mediaFiles} catalogue={files}
          onChange={value => setAdded({ ...added, media: value })} />}
      </div>
      {selected.length > 0 && <ToolReview selected={selected} components={files} />}
      {selected.some(c => c.state === "paused") && <p className="ij-note">Paused files stay paused until you choose Resume.</p>}
      {error && <p role="alert" className="ij-note">{error}</p>}
      <div className="ij-actions">
        <button type="button" className="ij-button" onClick={cancel}>{pending || (saved.voice && saved.media && saved.writing !== "none") ? "Close" : "Cancel"}</button>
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
