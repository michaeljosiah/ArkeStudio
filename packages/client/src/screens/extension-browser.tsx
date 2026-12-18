import { useState } from "react";
import { supportsRelease, type DirectoryReply, type ExtensionCatalogue, type ExtensionCommand } from "@arke-studio/contracts";
import { filterDirectory, type DirectoryFilters } from "../lib/directory-filter.js";
import { Button } from "../components/ui.js";

export function ExtensionBrowser({ manage, installed }: {
  manage: NonNullable<NonNullable<Window["arke"]>["extensions"]>;
  installed: ExtensionCatalogue["packages"];
}) {
  const [directory, setDirectory] = useState<DirectoryReply>();
  const [filters, setFilters] = useState<DirectoryFilters>({ query: "", kind: "", host: "", compatible: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(command: ExtensionCommand) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const reply = await manage(command);
      if (reply.status === "directory") setDirectory(reply);
      if (reply.status === "failed") setError(reply.reason);
    } catch {
      setError("Reopen Extensions to try again.");
    } finally {
      setBusy(false);
    }
  }
  const index = directory?.index;
  const releases = filterDirectory(index?.releases ?? [], installed, filters);
  const stale = directory?.state === "stale" || (index && Date.parse(index.expires) <= Date.now());
  return <section>
    <Button variant="secondary" disabled={busy} onClick={() => void run({ kind: "directory", refresh: false })}>
      Browse cached catalogue
    </Button>
    {directory?.state === "unconfigured" && <p>The catalogue pilot is unavailable in this build. You can install a local pack.</p>}
    {directory && directory.state !== "unconfigured" && <>
      <p>Refresh contacts GitHub for the public list. It sends no world data or installed pack list.</p>
      <Button variant="secondary" disabled={busy} onClick={() => void run({ kind: "directory", refresh: true })}>
        Refresh catalogue
      </Button>
    </>}
    {busy && <p role="status">Checking release details…</p>}
    {error && <p role="alert">{error}</p>}
    {index && <>
      <p>Signed list #{index.sequence} · issued {index.issued} · expires {index.expires}</p>
      {stale && <p role="alert">This list is out of date. Refresh to download.</p>}
      <label>Search catalogue <input type="search" className="fy-fact__input" value={filters.query}
        onChange={event => setFilters({ ...filters, query: event.target.value })} /></label>
      <label>Contribution <select value={filters.kind} onChange={event => setFilters({ ...filters, kind: event.target.value })}>
        <option value="">All types</option>
        {[...new Set(index.releases.flatMap(item => item.categories))].sort().map(kind =>
          <option key={kind} value={kind}>{kind}</option>)}
      </select></label>
      <label>Host <select value={filters.host} onChange={event => setFilters({ ...filters, host: event.target.value })}>
        <option value="">Any host</option>
        <option value="windows-x64">Windows x64</option>
        <option value="other">Other hosts</option>
      </select></label>
      <label><input type="checkbox" checked={filters.compatible}
        onChange={event => setFilters({ ...filters, compatible: event.target.checked })} /> Compatible only</label>
      {!releases.length && <p role="status">No matching releases.</p>}
      {releases.map(item => {
        const local = installed.find(pack => pack.id === item.id && "version" in pack);
        const version = local && "version" in local ? local.version : undefined;
        const repo = "https://github.com/" + item.publisher + "/" + item.repository;
        return <article key={item.id + "@" + item.version}>
          <h3>{item.name} · {item.version}</h3>
          <p>{item.id} · Verified GitHub publisher @{item.publisher} · {item.license}</p>
          <p>{item.categories.join(", ")} · {item.host} · API {item.apiVersion}</p>
          <p>Tested on Studio {item.testedStudio} · {item.changes}</p>
          <p>Access declared by publisher · {item.access}</p>
          <p><a href={repo + "/tree/" + item.sourceCommit} target="_blank" rel="noreferrer">Source at review ↗</a>
            {" · "}<a href={repo + "/issues"} target="_blank" rel="noreferrer">Publisher support ↗</a>
            {" · "}<a href="https://github.com/michaeljosiah/ArkeStudio/issues/new?template=extension-report.yml"
              target="_blank" rel="noreferrer">Report listing ↗</a></p>
          <p>{item.review === "delisted" ? "Delisted. Check publisher support."
            : item.review === "withdrawn" ? "Withdrawn. Disable this version and check for a correction."
            : "Reviewed for this release. Installation grants no additional permissions."}</p>
          <p>{item.asset} · {item.bytes} bytes · SHA-256 {item.sha256}</p>
          {version && <p>Installed version {version}</p>}
          {!supportsRelease(item) ? <p>Requires a different host or API.</p> : item.review === "approved" &&
            <Button variant="secondary" disabled={busy || stale} onClick={() => void run({
              kind: "download-extension", sequence: index.sequence, id: item.id, sha256: item.sha256,
            })}>Download and review {item.name}</Button>}
        </article>;
      })}
    </>}
  </section>;
}
