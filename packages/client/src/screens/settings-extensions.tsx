import { useState } from "react";
import type { ExtensionCatalogue, ExtensionCommand } from "@arke-studio/contracts";
import { Button } from "../components/ui.js";
import { openDataFolder, useStoreSelector } from "../lib/store.js";
import { isRemoteSession } from "../lib/remote-session.js";

export function SettingsExtensionsScreen() {
  const catalogue = useStoreSelector(store => store.state?.app.extensions);
  const manage = typeof window !== "undefined" && !isRemoteSession() ? window.arke?.extensions : undefined;
  return <ExtensionLibrary catalogue={catalogue} manage={manage} />;
}

export function ExtensionLibrary({ catalogue, manage }: {
  catalogue?: ExtensionCatalogue;
  manage?: NonNullable<Window["arke"]>["extensions"];
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(command: ExtensionCommand) {
    if (!manage || busy) return;
    setError("");
    setBusy(true);
    try {
      const result = await manage(command);
      if (result.status === "failed") setError(result.reason);
    } catch {
      setError("Studio is unavailable. Reopen Extensions and try again.");
    } finally {
      setBusy(false);
    }
  }

  const ready = catalogue?.status === "ready";
  const recovery = catalogue?.status === "safe-mode" || catalogue?.packages.some(pack => "problem" in pack);
  return <div data-screen="settings-extensions" className="fy-set fy-set--general remote-access" style={{ overflowWrap: "anywhere" }}>
    <h1 className="fy-pane__name">Extensions</h1>
    {catalogue?.status === "safe-mode" && <p>Safe mode skipped installed packs. Move the affected pack out of the extensions folder, then restart Studio normally.</p>}
    {(!catalogue || catalogue.status === "unavailable") && <p>The extension library is unavailable.</p>}
    {!manage && <p>Install and manage skill packs in Studio on your PC.</p>}
    {manage && ready && <Button disabled={busy} onClick={() => void run({ kind: "install" })}>Install from file…</Button>}
    {manage && recovery && <Button variant="secondary" onClick={() => openDataFolder()}>Open data folder</Button>}
    {busy && <p role="status">Waiting for Studio…</p>}
    {error && <p role="alert">{error}</p>}
    {ready && !catalogue.packages.length && <p>No skill packs installed.</p>}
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
          <summary>{pack.skills.length === 1 ? "1 skill" : pack.skills.length + " skills"}</summary>
          <ul>{pack.skills.map(skill => <li key={skill.id}>{skill.title}</li>)}</ul>
          <p>Unverified publisher · No additional permissions</p>
        </details>
        {manage && <div className="remote-access__row">
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => change(pack.enabled ? "disable" : "enable")}>{pack.enabled ? "Disable" : "Enable"}</Button>
          {pack.previousVersion && <Button size="sm" variant="secondary" disabled={busy} onClick={() => change("rollback")}>Roll back to {pack.previousVersion}</Button>}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => change("remove")}>Remove</Button>
        </div>}
      </section>;
    })}
  </div>;
}
