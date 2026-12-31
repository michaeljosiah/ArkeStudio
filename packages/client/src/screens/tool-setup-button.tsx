import { lazy, Suspense, useRef, useState } from "react";
import { EditorDialog } from "../components/editor-dialog.js";
import { isRemoteSession } from "../lib/remote-session.js";
import { checkOnboarding, useConnection, useStoreSelector } from "../lib/store.js";

// The detailed setup and its shared Settings sign-in controls must only load when requested.
const ToolSetup = lazy(() => import("./tool-setup.js").then(module => ({ default: module.ToolSetup })));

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
    {open && <Suspense fallback={<EditorDialog open title="Set up tools" onClose={() => setOpen(false)}
      returnFocus={() => field.current?.isConnected ? field.current : null}>
      <div className="ij"><p role="status">Opening setup…</p><button type="button" className="ij-button" onClick={() => setOpen(false)}>Cancel</button></div>
    </EditorDialog>}>
      <ToolSetup app={app} saved={plan} connected={connected} close={() => setOpen(false)}
        returnFocus={() => field.current?.isConnected ? field.current : null} />
    </Suspense>}
  </>;
}
