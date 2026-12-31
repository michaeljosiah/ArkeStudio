import type { ReactNode } from "react";
import { componentIsSettled, remainingDownloadMb, type SetupComponent } from "@arke-studio/contracts";
import { Check } from "../components/icons.js";

export function Row({ title, detail, state = "Included", icon = <Check size={18} /> }: { title: string; detail: ReactNode; state?: string; icon?: ReactNode }) {
  return <div className="ij-row">{icon}<div><strong>{title}</strong><p>{detail}</p></div><span className="ij-state">{state}</span></div>;
}
export const size = (mb: number) => mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.ceil(mb)} MB`;
export function ToolChoice({ title, detail, icon, checked, disabled, onChange, files, catalogue }: {
  title: string; detail: string; icon: ReactNode; checked: boolean; disabled: boolean; onChange(value: boolean): void;
  files: SetupComponent[]; catalogue: SetupComponent[];
}) {
  const amount = files.length === 0 ? "Unavailable" : files.every(c => componentIsSettled(c.state))
    ? "Already here" : size(remainingDownloadMb(files, catalogue));
  return <label className="ij-tool">
    <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
    {icon}<span><strong>{title}</strong><span>{detail}</span></span><span className="ij-state">{amount}</span>
  </label>;
}
export const accounts = [{ id: "openai" as const, name: "ChatGPT", detail: "Sign in with your ChatGPT account.", note: "Requires an eligible plan · uses your plan’s allowance" },
  { id: "github-copilot" as const, name: "GitHub Copilot", detail: "Sign in with your GitHub account.", note: "Requires Copilot access · uses your plan’s allowance" }];

function LicenceSource({ licence }: { licence: NonNullable<SetupComponent["licence"]> }) {
  let href: string | null = null;
  try {
    const source = new URL(licence.source.startsWith("https://") ? licence.source : `https://${licence.source}`);
    if (source.protocol === "https:" && !source.username && !source.password) href = source.href;
  } catch { /* Keep any non-URL catalogue description as plain text. */ }
  return <>{licence.name} · {href ? <a className="fy-set__link" href={href} target="_blank" rel="noopener noreferrer">Review upstream terms</a> : licence.source}</>;
}

export function ToolReview({ selected, components, advanced = false }: {
  selected: SetupComponent[]; components: SetupComponent[]; advanced?: boolean;
}) {
  const missing = selected.filter(c => !componentIsSettled(c.state));
  const downloadMb = remainingDownloadMb(selected, components);
  const peakMb = missing.reduce((sum, c) => sum + (c.installedMb ?? c.sizeMb), 0);
  return <>
    <div className="ij-facts"><div aria-live="polite" aria-atomic="true"><span>Download remaining</span><strong>{selected.length ? size(downloadMb) : "No downloads selected"}</strong></div><div><span>Kept on disk</span><strong>{missing.length ? "Not yet measured" : "No extra files"}</strong></div><div><span>Setup space estimate</span><strong>{size(peakMb)}</strong></div></div>
    <p className="ij-note">Only missing selected files count. Setup checks each actual destination before downloading. These catalogue estimates do not guarantee the final installed size.</p>
    {missing.some(c => c.blockedBy === "disk") && <p className="ij-note">Some selected downloads need more space. Their destination and required space are shown below. You can change the selection or start writing while you make room.</p>}
    {selected.length > 0 && <details open={advanced || undefined}><summary>{advanced ? "Dependencies and destinations" : "Download details"}</summary>{selected.map(c => <Row key={c.id} title={c.displayName}
      detail={<>{c.installLocation ?? "Managed by the selected service"}
        {!componentIsSettled(c.state) && <> · {size(c.installedMb ?? c.sizeMb)} setup space</>}
        <br />{c.licence ? <LicenceSource licence={c.licence} /> : "Upstream licence not listed in this catalogue. Review the original model or tool's terms before installation."}
        {c.caveat && <><br />{c.caveat}</>}
        {c.blockedBy === "disk" && c.detail && <><br />{c.detail}</>}</>}
      state={componentIsSettled(c.state) ? "Already here" : size(remainingDownloadMb([c], components))} />)}</details>}
  </>;
}
