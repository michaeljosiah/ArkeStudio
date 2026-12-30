import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { NEW_ONBOARDING, type OnboardingStatus } from "@arke-studio/contracts";
import { ArrowRight, Folder } from "../components/icons.js";
import { EnvironmentWarnings } from "../components/environment-warnings.js";
import { checkOnboarding, reconnectNow, saveOnboarding, subscribeCommandFailures } from "../lib/store.js";

/** Turns 304a and 304f. Startup still owns routing after the coordinator confirms the choice. */
export function FirstRunWelcome({ workspace, connected, startLocal }: {
  workspace: OnboardingStatus["workspace"]; connected: boolean; startLocal: boolean;
}) {
  const navigate = useNavigate();
  const heading = useRef<HTMLHeadingElement>(null);
  const submitted = useRef(false);
  const checked = useRef(false);
  const [pending, setPending] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const desktop = typeof window === "undefined" ? undefined : window.arke;
  const blocked = workspace?.ready === false;
  const disabled = pending || choosing || !connected;

  function choose(persona: "lightweight" | "guided" | "advanced") {
    if (disabled || submitted.current || blocked) return;
    submitted.current = true;
    setPending(true);
    setError(null);
    // Consume a pre-snapshot press once. On reconnect, wait for the saved plan or an explicit retry.
    navigate("/starting", { replace: true });
    const local = persona === "lightweight";
    saveOnboarding({ ...NEW_ONBOARDING, persona, step: local ? "done" : "check" }, local ? "finish" : "save");
  }

  useEffect(() => subscribeCommandFailures(event => {
    if (event.command === "save-onboarding" && submitted.current) {
      submitted.current = false;
      setPending(false);
      setError(event.reason);
      checkOnboarding("workspace");
    } else if (event.command === "check-onboarding") setError(event.reason);
  }), []);
  useEffect(() => {
    if (!connected) {
      checked.current = false;
      submitted.current = false;
      setPending(false);
      return;
    }
    if (startLocal && !blocked) {
      choose("lightweight");
    } else if (!checked.current && !submitted.current) {
      checked.current = true;
      checkOnboarding("workspace");
    }
  }, [connected, startLocal, blocked]);
  useEffect(() => { heading.current?.focus(); }, [blocked]);

  async function changeFolder() {
    if (!desktop?.chooseWorkspaceFolder || disabled) return;
    setChoosing(true);
    setError(null);
    try {
      const result = await desktop.chooseWorkspaceFolder();
      if (result.reason) setError(result.reason);
    } catch {
      setError("Arke couldn’t open the folder chooser. Your current folder is unchanged.");
    } finally { setChoosing(false); }
  }
  const folderButton = desktop?.chooseWorkspaceFolder && <button type="button" disabled={disabled} onClick={changeFolder}
    className={blocked ? "ij-button ij-primary" : "ij-link"}>{blocked ? "Choose another folder" : "Change folder"}</button>;

  return <div className="ij-content ij-welcome">
    {blocked && <div className="ij-step">YOUR ARKE FOLDER</div>}
    <h2 ref={heading} tabIndex={-1}>{blocked ? "Choose a folder where Arke can save." : "Welcome to Arke Studio"}</h2>
    {!connected && <p className="ij-note" role="status">Reconnecting to your studio…{" "}
      {!desktop && <button type="button" className="ij-link" onClick={reconnectNow}>Try again</button>}</p>}
    {error && error !== workspace?.detail && <p className="ij-note" role="alert">{error}</p>}
    {blocked ? <>
      <p className="ij-lead" role="alert">{workspace.detail ?? "Arke couldn’t save here."} Your existing files are unchanged.</p>
      <p className="ij-note">{workspace.path}</p>
      <div className="ij-actions">
        <button type="button" className="ij-button" disabled={disabled} onClick={() => { setError(null); checkOnboarding("workspace"); }}>Check again</button>
        {folderButton}
      </div>
    </> : <>
      <p className="ij-lead">Build your first world on this computer. You can start without an account or any extra downloads.</p>
      <button type="button" className="ij-button ij-primary" disabled={disabled} onClick={() => choose("lightweight")}>
        Start creating <ArrowRight size={18} />
      </button>
      <div className="ij-alternatives">
        <button type="button" className="ij-link" disabled={disabled || !workspace?.ready} onClick={() => choose("guided")}>Set up AI now</button>
        <button type="button" className="ij-link" disabled={disabled || !workspace?.ready} onClick={() => choose("advanced")}>Advanced setup</button>
      </div>
      <div className="ij-folder"><Folder size={17} /><span>{workspace?.path ?? "Checking your Arke folder…"}</span>{folderButton}</div>
      {error && !workspace && <button type="button" className="ij-link" disabled={disabled}
        onClick={() => { setError(null); checkOnboarding("workspace"); }}>Check again</button>}
    </>}
    {pending && <p className="ij-note" role="status">Saving your choice…</p>}
    <EnvironmentWarnings />
  </div>;
}
