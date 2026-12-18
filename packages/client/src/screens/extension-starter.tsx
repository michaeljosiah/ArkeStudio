import { useState } from "react";
import { Link } from "react-router";
import type { StarterPreview } from "@arke-studio/contracts";
import { Button, Checkbox, Select } from "../components/ui.js";
import { EditorDialog } from "../components/editor-dialog.js";

export function ExtensionStarter({ world, id, revision, manage }: {
  world: { worldId: string; name: string };
  id: string;
  revision: string;
  manage: NonNullable<NonNullable<Window["arke"]>["extensions"]>;
}) {
  const [preview, setPreview] = useState<StarterPreview>();
  const [chosen, setChosen] = useState<string[]>([]);
  const [productionId, setProduction] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [staged, setStaged] = useState(false);

  async function request(stage?: StarterPreview) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const shared = { id, revision, worldId: world.worldId };
      const result = await manage(stage
        ? { ...shared, kind: "stage-starter", base: stage.base, sheets: chosen, productionId: productionId || undefined }
        : { ...shared, kind: "preview-starter" });
      if (result.status === "failed") setMessage(result.reason);
      if (result.status === "starter") {
        setChosen([]);
        setProduction("");
        setStaged(false);
        setPreview(result);
      }
      if (result.status === "staged") {
        setPreview(undefined);
        setStaged(true);
      }
    } catch {
      setMessage("Studio is unavailable. Check Proposals before trying again.");
    } finally { setBusy(false); }
  }

  const style = preview?.starter.proseStyle;
  const missing = preview?.starter.sheets.find(item => chosen.includes(item.id) && item.links.some(link => !chosen.includes(link)));
  const feedback = message && <p role="alert">{message}</p>;
  return <>
    <Button size="sm" variant="secondary" disabled={busy} onClick={() => void request()}>Preview starter…</Button>
    {!preview && feedback}
    {staged && <p role="status">Ready for your decision. <Link to={`/w/${world.worldId}/proposals`}>Review proposals</Link></p>}
    <EditorDialog open={!!preview} title={"Copy into " + world.name} subtitle={id} width={560}
      onClose={() => { if (!busy) { setPreview(undefined); setMessage(""); } }}>
      {preview && <div style={{ padding: 20, overflowY: "auto", overflowWrap: "anywhere", display: "grid", gap: 16, justifyItems: "start" }}>
        <p>Choose new sheets. Existing work stays unchanged. You’ll review one proposal before anything is added.</p>
        {preview.starter.sheets.map(sheet => {
          const conflict = preview.conflicts.find(entry => entry.id === sheet.id);
          return <section key={sheet.id} style={{ display: "grid", gap: 4 }}>
            <Checkbox label={sheet.name + " · " + sheet.kind} checked={chosen.includes(sheet.id)} disabled={busy || !!conflict}
              onChange={event => setChosen(event.target.checked ? [...chosen, sheet.id] : chosen.filter(item => item !== sheet.id))} />
            {conflict && <details><summary>Already in use · Compare with current text</summary>
              <p style={{ whiteSpace: "pre-wrap" }}>{conflict.current}</p><b>From this pack</b></details>}
            {sheet.sections.map(section => <p key={section.heading} style={{ whiteSpace: "pre-wrap" }}>
              <strong>{section.heading}</strong> · {section.body}</p>)}
            {sheet.links.length > 0 && <p>Requires {sheet.links.map(link =>
              preview.starter.sheets.find(item => item.id === link)?.name).join(", ")}</p>}
          </section>;
        })}
        {style && <section style={{ display: "grid", gap: 4, justifyItems: "start" }}>
          <h3>Prose style</h3>
          <p>{style.pov} · {style.tense} · {style.voice}</p>
          <Select label="Copy prose style to story" disabled={busy} value={productionId} onChange={event => setProduction(event.target.value)}>
            <option value="">Skip prose style</option>
            {preview.stories.map(story => <option key={story.id} value={story.id} disabled={story.occupied}>
              {story.title}{story.occupied ? " · Already has a style or proposal" : ""}</option>)}
          </Select>
          {!preview.stories.length && <p>Create a story to use this style.</p>}
        </section>}
        {missing && <p role="status">Select the linked sheets for {missing.name} too.</p>}
        {feedback}
        <Button variant="primary" disabled={busy || !!missing || (!chosen.length && !productionId)}
          onClick={() => void request(preview)}>{busy ? "Preparing…" : "Create proposal"}</Button>
      </div>}
    </EditorDialog>
  </>;
}
