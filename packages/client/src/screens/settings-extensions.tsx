import { useEffect, useRef, useState } from "react";
import type { ExtensionCatalogue, ExtensionCommand, WorldDependency } from "@arke-studio/contracts";
import { Button } from "../components/ui.js";
import { openDataFolder, useStoreSelector } from "../lib/store.js";
import { isRemoteSession } from "../lib/remote-session.js";
import { ReportShortcut, reportItems } from "./selection-reports.js";
import { InspectorSettings } from "./chapter-inspectors.js";
import { ExtensionBrowser } from "./extension-browser.js";
import { WritingSettings } from "./writing-bridge.js";
import { ToolAccessControl } from "./tool-access.js";
import { ExtensionStarter } from "./extension-starter.js";

export function SettingsExtensionsScreen() {
  const catalogue = useStoreSelector(store => store.state?.app.extensions);
  const world = useStoreSelector(store => store.state?.world?.meta);
  const manage = typeof window !== "undefined" && !isRemoteSession() ? window.arke?.extensions : undefined;
  return <ExtensionLibrary key={world?.worldId}
    catalogue={catalogue} manage={manage} world={world} />;
}

export function ExtensionLibrary({ catalogue, manage, world }: {
  world?: { worldId: string; name: string };
  catalogue?: ExtensionCatalogue;
  manage?: NonNullable<Window["arke"]>["extensions"];
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<{ records: WorldDependency[]; revision?: string }>();
  const opener = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (busy || !opener.current) return;
    const target = opener.current;
    opener.current = null;
    if (document.activeElement === document.body) {
      (target.isConnected ? target : panel.current?.querySelector("button"))?.focus();
    }
  }, [busy]);
  async function run(command: ExtensionCommand) {
    if (!manage || busy) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setError("");
    setBusy(true);
    setReport(undefined);
    try {
      const result = await manage(command);
      if (result.status === "failed") setError(result.reason);
      if (result.status === "dependencies") setReport({ records: result.records, revision: catalogue?.revision });
    } catch {
      setError("Studio is unavailable. Reopen Extensions and try again.");
    } finally {
      setBusy(false);
    }
  }

  const ready = catalogue?.status === "ready";
  const recovery = catalogue?.status === "safe-mode" || catalogue?.packages.some(pack => "problem" in pack);
  return <div ref={panel} data-screen="settings-extensions" className="fy-set fy-set--general remote-access" style={{ overflowWrap: "anywhere" }}>
    <h1 className="fy-pane__name">Extensions</h1>
    <a className="fy-fact__link" href="https://github.com/michaeljosiah/ArkeStudio/blob/main/docs/extensions/README.md"
      target="_blank" rel="noreferrer">Extension guide ↗</a>
    {catalogue?.status === "safe-mode" && <p>Safe mode skipped installed packs. Move the affected pack out of the extensions folder, then restart Studio normally.</p>}
    {(!catalogue || catalogue.status === "unavailable") && <p>The extension library is unavailable.</p>}
    {manage && catalogue && reportItems(catalogue).length > 0 && <ReportShortcut />}
    {!manage && <p>Install and manage packs in Studio on your PC.</p>}
    {manage && ready && <Button disabled={busy} onClick={() => void run({ kind: "install" })}>Install from file…</Button>}
    {manage && ready && <ExtensionBrowser manage={manage} installed={catalogue.packages} />}
    {manage && recovery && <Button variant="secondary" onClick={() => openDataFolder()}>Open data folder</Button>}
    {busy && <p role="status">Waiting for Studio…</p>}
    {error && <p role="alert">{error}</p>}
    {manage && world && <section>
      <h2>{world.name}</h2>
      <Button variant="secondary" disabled={busy} onClick={() => void run({ kind: "world-dependencies", worldId: world.worldId })}>Check world dependencies</Button>
      {report && report.revision === catalogue?.revision && <DependencyReport records={report.records} />}
    </section>}
    {ready && !catalogue.packages.length && <p>No packs installed.</p>}
    {catalogue?.packages.map(pack => {
      if ("problem" in pack) return <section key={pack.id}>
        <h2>{pack.id}</h2>
        <p>Unreadable pack. Restore its file in the extensions folder from a backup.</p>
      </section>;
      const change = (kind: "enable" | "disable" | "rollback" | "remove") =>
        void run({ kind, id: pack.id, revision: pack.revision });
      return <section key={pack.id}>
        <h2>{pack.name}</h2>
        <p>{pack.id} · v{pack.version} · {pack.enabled ? "Enabled" : "Disabled"}</p>
        <details>
          <summary>{[pack.hasStarter && "World starter",
            pack.sheets && "Custom sheets",
            pack.workflows && "Chapter workflows",
            pack.writing && "Writing runtime",
            pack.services && "Image services",
            pack.panels && "Chapter inspectors",
            pack.tools && "Continuity checks",
            pack.formats && "File formats",
            pack.reports && "Selection reports",
            pack.skills.length > 0 && (pack.skills.length === 1 ? "1 skill" : pack.skills.length + " skills"),
            pack.models && (pack.models.length === 1 ? "1 model" : pack.models.length + " models"),
            pack.effects && (pack.effects.length === 1 ? "1 effect" : pack.effects.length + " effects")].filter(Boolean).join(" · ")}</summary>
          <ul>{pack.skills.map(skill => <li key={skill.id}>{skill.title}</li>)}
            {pack.sheets?.map(sheet => <li key={sheet.id}>{sheet.label} · Characters → Custom sheets</li>)}
            {pack.workflows?.map(flow => <li key={flow.id}>{flow.label} · Chapter → Audiobook</li>)}
            {pack.writing && <li>{pack.writing.label} · Pair before reviewing a saved chapter</li>}
            {pack.panels?.map(panel => <li key={panel.id}>{panel.title} · Chapter inspector</li>)}
            {pack.tools?.map(item => <li key={item.id}>{item.id} · Read-only check · Allow each assistant separately</li>)}
            {pack.formats?.map(item => <li key={item.id}>{item.title} · Chapters → File formats</li>)}
            {pack.reports?.map(item => <li key={item.id}>{item.title} · Local WebAssembly · Approve each selection</li>)}
            {pack.models?.map((name, index) => <li key={index}>{name} · {pack.enabled ? "AI models" : "Enable this pack to use its models."}</li>)}
            {pack.effects?.map(effect => <li key={effect.id}>{effect.label} · Effects library</li>)}</ul>
          <p>Unverified publisher · No additional permissions</p>
        </details>
        {ready && pack.enabled && pack.panels?.map(panel => <InspectorSettings key={pack.revision + "/" + panel.id}
          id={pack.id + "/" + panel.id} title={panel.title} world={world?.worldId} />)}
        {manage && pack.enabled && pack.writing && <WritingSettings key={pack.revision}
          manage={manage} id={pack.id} revision={pack.revision} item={pack.writing} />}
        {manage && world && pack.enabled && pack.tools?.map(tool => <ToolAccessControl
          key={catalogue?.revision + "/" + tool.id} manage={manage}
          command={{ kind: "tool-access", id: pack.id, revision: pack.revision, worldId: world.worldId, tool: tool.id }} />)}
        {manage && !world && pack.tools && <p>Open a world to manage tool access.</p>}
        {pack.services?.map(service => {
          const act = (action: "connect" | "check" | "forget") =>
            run({ kind: "image-service", action, model: service.model, revision: pack.revision });
          return <div key={service.model}>
            <strong>{service.name}</strong> · {service.origin}
            <p>{!pack.enabled ? "Enable the pack to manage this service." : service.ready
              ? "Connected · Review the unverified price in AI models."
              : service.configured ? "Check access to use this service." : "Not connected"}</p>
            {manage && pack.enabled && <>
              <p>To connect, copy a token issued for this address. Studio will ask before reading your clipboard.</p>
              <div className="remote-access__row">
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => act("connect")}>
                  {service.configured ? "Replace token" : "Connect service"}
                </Button>
                {service.configured && <>
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => act("check")}>Check access</Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => act("forget")}>Forget token</Button>
                </>}
              </div>
            </>}
          </div>;
        })}
        {manage && pack.enabled && pack.hasStarter && (world
          ? <ExtensionStarter key={pack.revision} id={pack.id} revision={pack.revision} world={world} manage={manage} />
          : <p>Open a world to preview the starter.</p>)}
        {manage && <div className="remote-access__row">
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => change(pack.enabled ? "disable" : "enable")}>{pack.enabled ? "Disable" : "Enable"}</Button>
          {pack.previousVersion && <Button size="sm" variant="secondary" disabled={busy} onClick={() => change("rollback")}>Roll back to {pack.previousVersion}</Button>}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => change("remove")}>Remove</Button>
        </div>}
      </section>;
    })}
  </div>;
}

const remedy = {
  available: "Matching pack available.",
  disabled: "Enable the pack or restart without safe mode.",
  mismatched: "Restore the exact pack used for this record.",
  missing: "Install the matching pack from a trusted copy.",
  unsupported: "Open with a Studio version that supports this data.",
};

export function DependencyReport({ records }: { records: WorldDependency[] }) {
  if (!records.length) return <p role="status">This world has no live extension dependencies.</p>;
  return <div>
    <p role="status">You can still read the text below and work on the rest of the world.</p>
    {records.map(record => <details key={record.id}>
      <summary>{record.fallback.title} · {record.status}</summary>
      <p>{record.contribution} · Pack {record.packageVersion} · Data v{record.dataVersion}</p>
      <p>{remedy[record.status]}</p>
      <p style={{ whiteSpace: "pre-wrap" }}>{record.fallback.text}</p>
    </details>)}
  </div>;
}
