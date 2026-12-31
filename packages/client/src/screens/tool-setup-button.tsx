import { lazy, Suspense, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Sparkle } from "../components/icons.js";
import { CONTEXT_COPY, contextualReady, contextualSettingsPath, type ToolContext } from "./tool-context.js";
import { EditorDialog } from "../components/editor-dialog.js";
import { isRemoteSession } from "../lib/remote-session.js";
import { checkOnboarding, useConnection, useStoreSelector } from "../lib/store.js";

// The detailed setup and its shared Settings sign-in controls must only load when requested.
const ToolSetup = lazy(() => import("./tool-setup.js").then(module => ({ default: module.ToolSetup })));

// A dismissal is scoped to the relevant capability for this renderer session, not a route.
// Navigating away from Bible and back must not revive it.
const dismissedContexts = new Set<ToolContext>();
type FieldSnapshot = { element: HTMLElement; anchor?: { node: Node; offset: number }; focus?: { node: Node; offset: number }; input?: { start: number | null; end: number | null; direction: "forward" | "backward" | "none" | null } };
function captureField(): FieldSnapshot | null {
  const element = document.activeElement;
  if (!(element instanceof HTMLElement) || !element.matches("textarea, input, [contenteditable=true]")) return null;
  const snapshot: FieldSnapshot = { element };
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    snapshot.input = { start: element.selectionStart, end: element.selectionEnd, direction: element.selectionDirection };
  } else {
    const selection = document.getSelection();
    if (selection?.rangeCount && selection.anchorNode && selection.focusNode && element.contains(selection.anchorNode) && element.contains(selection.focusNode)) {
      snapshot.anchor = { node: selection.anchorNode, offset: selection.anchorOffset };
      snapshot.focus = { node: selection.focusNode, offset: selection.focusOffset };
    }
  }
  return snapshot;
}
function returnField(snapshot: FieldSnapshot | null): HTMLElement | null {
  if (!snapshot?.element.isConnected) return null;
  const element = snapshot.element;
  queueMicrotask(() => {
    if (document.activeElement !== element) return;
    if (snapshot.input && (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
      const { start, end, direction } = snapshot.input;
      if (start !== null && end !== null) element.setSelectionRange(start, end, direction ?? undefined);
    } else if (snapshot.anchor?.node.isConnected && snapshot.focus?.node.isConnected) {
      // Preserve direction as well as the endpoints; never restore a stale, replaced document.
      const a = snapshot.anchor, f = snapshot.focus;
      if (element.contains(a.node) && element.contains(f.node)) {
        try { document.getSelection()?.setBaseAndExtent(a.node, a.offset, f.node, f.offset); }
        catch { /* A changed document must not receive a stale selection. */ }
      }
    }
  });
  return element;
}

/** Turn 305f. Optional, contextual entry; detailed setup remains a local overlay. */
export function ToolSetupButton({ context, readyActions, advanced = false }: { context?: ToolContext; readyActions?: ReactNode; advanced?: boolean } = {}) {
  const state = useStoreSelector(store => store.state);
  const app = state?.app;
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState<ToolContext | null>(null);
  const connected = useConnection() === "open";
  const field = useRef<FieldSnapshot | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const plan = app?.onboarding?.plan;
  if (!app || isRemoteSession() || plan?.step !== "done") return null;
  const legacy = !plan.persona;
  const ready = !!context && connected && contextualReady(state, context);
  const visible = !!context && connected && !ready && dismissed !== context && !dismissedContexts.has(context);
  const dismiss = () => { if (context) { dismissedContexts.add(context); setDismissed(context); } };
  const close = () => { dismiss(); setOpen(false); };
  const restore = () => returnField(field.current) ?? opener.current;
  const label = advanced ? "Advanced Setup" : context ? visible ? "Set up AI" : "AI tools" : "Set up tools";
  const controls = <>
      {visible && <><Sparkle size={16} /><span>{CONTEXT_COPY[context!].title}</span></>}
      {context && !connected && <span role="status">Reconnect to check AI tools. You can keep working.</span>}
      {ready && <><Sparkle size={16} /><span role="status">AI tools ready</span>{readyActions}</>}
      {legacy ? <Link ref={node => { opener.current = node; }} className="fy-set__link fy-tool-open" to={advanced ? "/settings/models?half=local" : contextualSettingsPath(context, !!app.aceMusic)} onClick={dismiss}>{label}</Link> :
      <button ref={node => { opener.current = node; }} type="button" className="fy-set__link fy-tool-open" aria-haspopup="dialog"
        onPointerDown={() => { field.current = captureField(); }}
        onClick={event => {
          if (event.detail === 0) field.current = null;
          setOpen(true);
          if (connected) checkOnboarding();
        }}>{label}</button>}
      {visible && <button type="button" className="fy-set__link" onPointerDown={() => { field.current = captureField(); }} onClick={() => {
        dismiss(); const target = restore(); target?.focus();
      }}>{CONTEXT_COPY[context!].preparation}</button>}
  </>;
  return <>
    {context ? <div className="fy-context-ai">{controls}</div> : controls}
    {open && <Suspense fallback={<EditorDialog open title="Set up tools" panelClassName={context ? "fy-context-ai-sheet" : undefined} onClose={close} returnFocus={restore}>
      <div className="ij"><p role="status">Opening setup.</p><button type="button" className="ij-button" onClick={close}>Cancel</button></div>
    </EditorDialog>}>
      <ToolSetup app={app} saved={plan} connected={connected} context={context} close={close} returnFocus={restore} />
    </Suspense>}
  </>;
}
