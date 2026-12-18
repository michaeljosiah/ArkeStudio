import { useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import type { ExtensionPanel } from "@arke-studio/contracts";
import { Button, Select } from "../components/ui.js";
import { PageSheet } from "../components/page-sheet.js";
import { useMediaQuery } from "../lib/media-query.js";
import { useStoreSelector } from "../lib/store.js";
import { devicePreferences as load, inspectors, repetitions, subscribeInspectorPrefs, updateDevicePreferences, type InspectorPrefs } from "../lib/inspector.js";

function Sensitivity({ label, value, set }: {
  label: string; value: InspectorPrefs["sensitivity"]; set: (value: InspectorPrefs["sensitivity"]) => void;
}) {
  return <label>{label}{" "}
    <Select label={label} value={value} onChange={e => set(e.target.value as InspectorPrefs["sensitivity"])}>
      <option value="high">High · 2 words</option>
      <option value="normal">Normal · 3 words</option>
      <option value="low">Low · 5 words</option>
    </Select>
  </label>;
}

export function InspectorSettings({ id, title, world }: { id: string; title: string; world?: string }) {
  const [scope, setScope] = useState<string | undefined>();
  const [prefs, setPrefs] = useState(() => load(id));
  const [message, say] = useState("");
  function update(value: InspectorPrefs | null) {
    try {
      updateDevicePreferences(id, scope, value);
      setPrefs(load(id, scope));
      say(value ? "Saved on this device." : scope ? "Using profile settings." : "Defaults restored.");
    } catch { say("This browser could not save the setting."); }
  }
  return <fieldset style={{ display: "grid", gap: 10, minWidth: 0 }}>
    <legend>{title} · Chapter inspector</legend>
    <label>Apply to{" "}
      <Select label="Apply to" value={scope ?? ""} onChange={e => {
        const next = e.target.value || undefined;
        setScope(next); setPrefs(load(id, next)); say("");
      }}>
        <option value="">This profile</option>
        {world && <option value={world}>This world on this device</option>}
      </Select>
    </label>
    <label>Placement{" "}
      <Select label="Placement" value={prefs.placement} onChange={e => update({ ...prefs, placement: e.target.value as InspectorPrefs["placement"] })}>
        <option value="sheet">Open on demand</option>
        <option value="pinned">Pin beside the chapter</option>
        <option value="hidden">Hide</option>
      </Select>
    </label>
    <Sensitivity label="Sensitivity" value={prefs.sensitivity} set={sensitivity => update({ ...prefs, sensitivity })} />
    <Button variant="ghost" onClick={() => update(null)}>Reset inspector</Button>
    <span role="status">{message}</span>
  </fieldset>;
}

type Chapter = { world: string; production: string; chapter: string; hash: string; saved: string | null };
type Report = { state: string; notes?: string[] };

function Inspector({ panel, prefs, saved }: { panel: ExtensionPanel; prefs: InspectorPrefs; saved: string | null }) {
  const [sensitivity, set] = useState(prefs.sensitivity);
  const [report, show] = useState<Report>({ state: "" });
  const work = useRef<ReturnType<typeof setTimeout> | null>(null);
  useLayoutEffect(() => () => { if (work.current !== null) clearTimeout(work.current); }, []);
  function cancel(state: string) {
    if (work.current !== null) clearTimeout(work.current);
    work.current = null;
    show({ state });
  }
  function check() {
    if (saved === null || work.current !== null) return;
    show({ state: "Checking…" });
    work.current = setTimeout(() => {
      work.current = null;
      try {
        const notes = repetitions(saved, sensitivity);
        show({ state: notes.length ? "Repeated phrases · up to 10 shown" : "No repeats found.", notes });
      } catch { show({ state: "Could not check this chapter. Try up to 128,000 characters." }); }
    }, 100);
  }

  return <section aria-label={panel.title} style={{ display: "grid", gap: 12, padding: 16, overflowWrap: "anywhere" }}>
    <h3>{panel.title}</h3>
    {panel.controls.map(control => {
      switch (control.kind) {
        case "text": return <p key={control.kind}>{control.value}</p>;
        case "list": return <ul key={control.kind}>{control.items.map((text, i) => <li key={i}>{text}</li>)}</ul>;
        case "field": return <Sensitivity key={control.kind} label={control.label} value={sensitivity}
          set={value => { cancel(""); set(value); }} />;
        case "button": return <Button key={control.kind} disabled={saved === null}
          onClick={() => work.current !== null ? cancel("Cancelled.") : check()}>
          {report.state === "Checking…" ? "Cancel check" : control.label}
        </Button>;
        case "diagnostics": return <div key={control.kind} role="status">
          {saved === null ? "Save the chapter to refresh the check." : report.state}
          {!!report.notes?.length && <ol>{report.notes.map(note => <li key={note}>{note}</li>)}</ol>}
        </div>;
      }
    })}
  </section>;
}

export function ChapterInspectors({ world, production, chapter, hash, saved }: Chapter) {
  const catalogue = useStoreSelector(store => store.state?.app.extensions);
  const wide = useMediaQuery("(min-width: 1400px)");
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const [settings, refresh] = useReducer(value => value + 1, 0);
  useLayoutEffect(() => catalogue?.status === "ready" && inspectors(catalogue).length
    ? subscribeInspectorPrefs(refresh) : undefined, [catalogue]);
  const panels = useMemo(() => inspectors(catalogue).map(item => ({ ...item, prefs: load(item.id, world) }))
    .filter(item => item.prefs.placement !== "hidden"), [catalogue, world, settings]);
  if (!panels.length) return null;
  const pinned = wide && panels.some(item => item.prefs.placement === "pinned");
  const render = (dock: boolean) => panels.filter(item => dock === (wide && item.prefs.placement === "pinned"))
    .map(item => <Inspector key={[world, production, chapter, hash, saved === null, item.id, item.revision, item.prefs.sensitivity].join("/")}
      panel={item.panel} prefs={item.prefs} saved={saved} />);
  const sheet = render(false);
  return <aside aria-label="Chapter inspectors" data-testid="chapter-inspectors"
    style={{ flex: pinned ? "0 0 280px" : "0 0 auto", order: 1, maxWidth: "100%", minWidth: 0,
      ...(pinned ? { overflowY: "auto", borderInlineStart: "1px solid var(--border)" } : {}) }}>
    {sheet.length > 0 && <>
      <Button ref={opener} variant="secondary" onClick={() => setOpen(true)}>Inspectors</Button>
      <PageSheet returnFocus={() => opener.current} open={open} onClose={() => setOpen(false)} title="Chapter inspectors">{sheet}</PageSheet>
    </>}
    {pinned && render(true)}
  </aside>;
}
