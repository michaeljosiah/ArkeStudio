import { OnYourPC } from "../components/on-your-pc.js";
import { isRemoteSession } from "../lib/remote-session.js";
import { useState } from "react";
import { Link } from "react-router";
import { adapterCommand, useStore } from "../lib/store.js";
import { Button, IconButton } from "../components/ui.js";
import { Info } from "../components/icons.js";
import { adapterLabel } from "@arke-studio/contracts";
import { EditorDialog } from "../components/editor-dialog.js";
import { RuntimeHead, RuntimeSection } from "./settings-parts.js";

/** initialFiles renders the pack's file list open, for a server-rendered test; the screen starts closed. */
export function SettingsAdaptersScreen({ initialFiles = false }: { initialFiles?: boolean } = {}) {
  const { state, connection } = useStore();
  const library = state?.app.adapters;
  const [acknowledging, setAcknowledging] = useState(false);
  const [checks, setChecks] = useState([false, false, false]);
  const [files, setFiles] = useState(initialFiles);
  const close = () => { setAcknowledging(false); setChecks([false, false, false]); };
  const enabled = library?.adultContent.enabled === true;
  const connected = connection === "open" && !!library;
  const rows = library?.entries ?? [];
  // One pack, not a row per publisher file (owner's direction, 2026-12-18): the file names are
  // explicit, so they sit behind the info button with everything needed to manage each one.
  const current = rows.filter(row => row.release.availability === "current");
  const installable = rows.filter(row => !row.reason && !row.installed);
  const bytes = installable.reduce((sum, row) => sum + row.release.source.bytes, 0);
  const onDisk = current.filter(row => row.installed).length;
  const untested = current.filter(row => !row.release.compatibility.some(pair => pair.state === "verified" || pair.state === "owner-approved")).length;
  const mb = (value: number) => Math.ceil(value / 1_000_000).toLocaleString();
  return <section data-screen="settings-adapters" className="fy-adapters">
    <RuntimeHead title="Content & safety" caps="On this device" tone={enabled ? "ok" : "idle"} state={enabled ? "Enabled" : "Off"} />
    <RuntimeSection label="Adult content" />
    <p>Choose whether adult adapters are available in your studio. Enabling access does not download files or start generation.</p>
    <Button disabled={!connected} onClick={() => enabled ? adapterCommand({ action: "disable-content" }) : setAcknowledging(true)}>
      {enabled ? "Turn off adult content" : "Enable adult content…"}
    </Button>
    {!library && <p>The adapter library is unavailable in this host.</p>}
    {library?.error && <p role="alert">{library.error}</p>}
    {!enabled && <p>Adult adapters and their previews are hidden. Your files and accepted work are kept.</p>}
    {enabled && <>
      <RuntimeSection label="Local H3 adapters" />
      <p>Install the pack here, then choose an adapter in Generate.</p>
      <p><Link to="/settings/downloads">Download progress and disk usage</Link></p>
      <Button disabled={!connected} onClick={() => adapterCommand({ action: "refresh" })}>Refresh status</Button>
      {rows.length > 0 && <article className="fy-fact fy-adapters__pack" data-testid="adapter-pack">
        <div className="fy-adapters__packhead">
          <strong>Adult video pack</strong>
          <IconButton label="Files in this pack" aria-expanded={files} aria-controls="adapter-pack-files" onClick={() => setFiles(!files)}><Info size={14} /></IconButton>
        </div>
        <p>{current.length} adapters · {onDisk} of {current.length} on disk · {mb(current.reduce((sum, row) => sum + row.release.source.bytes, 0))} MB{untested > 0 ? ` · ${untested} untested` : ""}</p>
        {isRemoteSession() ? <OnYourPC>adapter installation and files</OnYourPC> : <Button disabled={!connected || !installable.length}
          onClick={() => adapterCommand({ action: "install", releaseIds: installable.map(row => row.release.id) })}>
          {installable.length ? `Install pack · ${mb(bytes)} MB` : current.length && onDisk === current.length ? "Installed" : "Install pack"}
        </Button>}
        {files && <div id="adapter-pack-files" className="fy-adapters__files" role="region" aria-label="Files in this pack">
          {rows.map(row => {
            const tested = row.release.compatibility.some(pair => pair.state === "verified" || pair.state === "owner-approved");
            return <div key={row.release.id} className="fy-adapters__file">
              <p><b>{adapterLabel(row.release)}</b> · <code>{row.release.source.file}</code></p>
              <p>{mb(row.release.source.bytes)} MB · {row.installed ? "On disk" : "Not installed"} · {tested ? "Tested" : "Untested"} · {row.reason ?? "Available"}</p>
              <details><summary>Compatibility and source</summary>
                {row.release.compatibility.map(pair => <p key={pair.recipeId}>{pair.recipeId}: {pair.state === "unverified" ? "Untested. " : ""}{pair.reason}</p>)}
                <p>Source: <code>{row.release.source.repository}</code> at <code>{row.release.source.revision}</code></p>
                <p>SHA-256: <code style={{ overflowWrap: "anywhere" }}>{row.release.source.sha256}</code></p>
                <p>License source: <a href={row.release.license.url} target="_blank" rel="noreferrer">{row.release.license.name}</a></p>
              </details>
              {!isRemoteSession() && <Button disabled={!connected || !!row.reason || row.installed} onClick={() => adapterCommand({ action: "install", releaseIds: [row.release.id] })}>Install</Button>}
              <Button disabled={!connected || row.removed} onClick={() => adapterCommand({ action: "disable", releaseId: row.release.id })}>Disable</Button>
              {row.reason && <Button disabled={!connected} onClick={() => adapterCommand({ action: "restore", releaseId: row.release.id })}>Request fresh review</Button>}
              <Button disabled={!connected || row.removed} onClick={() => adapterCommand({ action: "remove", releaseId: row.release.id, deleteOwnedFile: false })}>Remove from catalogue</Button>
              {!isRemoteSession() && row.owned && row.installed && <Button disabled={!connected} onClick={() => adapterCommand({ action: "remove", releaseId: row.release.id, deleteOwnedFile: true })}>Remove downloaded file</Button>}
            </div>;
          })}
        </div>}
      </article>}
    </>}
    <EditorDialog open={acknowledging} onClose={close} labelledBy="adult-content-title" width="32rem" panelClassName="fy-adapters__ack">
      <h2 id="adult-content-title">Enable adult content?</h2>
      <p>This makes eligible adult image and video tools available on this device.</p>
      {["I am 18 or older and meet the adult-age requirement where I live.", "I choose to access adult images and videos, including nudity and sexually explicit content.", "I have the necessary rights and consent for the material I use."].map((label, index) =>
        <p key={label}><label><input type="checkbox" checked={checks[index]} onChange={event => setChecks(current => current.map((value, i) => i === index ? event.target.checked : value))} /> {label}</label></p>)}
      <Button onClick={close}>Keep off</Button>
      <Button disabled={!connected || !checks.every(Boolean)} onClick={() => { adapterCommand({ action: "enable", acknowledgement: { adultAge: true, explicitChoice: true, rightsAndConsent: true } }); close(); }}>Enable adult content</Button>
    </EditorDialog>
  </section>;
}
