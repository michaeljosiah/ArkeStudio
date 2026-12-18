import { useState } from "react";
import { Link } from "react-router";
import { worldSheets, type SheetEntry, type SheetLibrary, type ExtensionSheetCommand } from "@arke-studio/contracts";
import { Button, Checkbox, Input, Select, Textarea } from "../components/ui.js";
import { EditorDialog } from "../components/editor-dialog.js";
import { isRemoteSession } from "../lib/remote-session.js";
import { useWorld } from "../lib/store.js";

type RecordRow = SheetLibrary["records"][number];
type Draft = { descriptor: SheetLibrary["types"][number]; record?: RecordRow; entry: SheetEntry };
const grid = { display: "grid", gap: 12, minWidth: 0 };

export function CustomSheets() {
  const world = useWorld();
  const [open, show] = useState(false);
  const [busy, wait] = useState(false);
  const [message, say] = useState("");
  const [library, load] = useState<SheetLibrary>();
  const [draft, edit] = useState<Draft>();
  const [query, search] = useState("");
  const [staged, ready] = useState(false);
  const manage = typeof window !== "undefined" && !isRemoteSession() ? window.arke?.extensions : undefined;
  if (!manage || !world) return null;
  const worldId = world.meta.worldId;
  const sheets = worldSheets(world.sheets);

  async function request(command: ExtensionSheetCommand) {
    if (!manage || busy) return;
    show(true);
    wait(true);
    say("");
    ready(false);
    try {
      const result = await manage(command);
      if (result.status === "sheet-library") load(result);
      if (result.status === "failed") say(result.reason);
      if (result.status === "staged") {
        ready(true);
        edit(undefined);
      }
    } catch { say("Could not reach Studio. Check Proposals before trying again."); }
    finally { wait(false); }
  }

  const refresh = () => void request({ kind: "sheet-library", worldId });
  const results = library?.records.filter(row =>
    [row.title, row.text, row.type].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const entry = draft?.entry;
  function update(change: Partial<SheetEntry>) {
    if (draft) edit({ ...draft, entry: { ...draft.entry, ...change } });
  }
  function field(id: string, value: string | number) {
    const values = entry?.values.filter(row => row.field !== id) ?? [];
    if (value !== "") values.push({ field: id, value });
    update({ values });
  }

  return <>
    <Button size="sm" variant="ghost" onClick={refresh}>Custom sheets</Button>
    <EditorDialog open={open} width={580} title={draft?.descriptor.schema.label ?? "Custom sheets"}
      subtitle={draft?.descriptor.type ?? world.meta.name} onClose={() => {
        if (!busy) { show(false); edit(undefined); load(undefined); search(""); }
      }}>
      <div style={{ ...grid, overflowY: "auto", overflowWrap: "anywhere", padding: 20 }}>
        {busy && <p role="status">Working…</p>}
        {message && <p role="alert">{message}</p>}
        {staged ? <p role="status">Ready for your decision. <Link to={"/w/" + worldId + "/proposals"}>Review proposals</Link></p>
        : library && draft && entry ? <form style={grid} onSubmit={event => {
          event.preventDefault();
          void request({ kind: "stage-sheet", worldId, edit: { type: draft.descriptor.type,
            id: draft.record?.id, revision: draft.descriptor.revision, base: library.base, entry } });
        }}>
          <label>Name<Input required maxLength={160} value={entry.title}
            onChange={event => update({ title: event.target.value })} /></label>
          {draft.descriptor.schema.sections.map(section => <fieldset key={section.label} style={grid}>
            <legend>{section.label}</legend>
            {section.fields.map(item => {
              const value = entry.values.find(row => row.field === item.id)?.value ?? "";
              const attrs = { value, required: item.required, "aria-label": item.label };
              const target = item.kind === "reference" ? item.target : null;
              const route = target === "character" ? "cast" : target + "s";
              return <div key={item.id} style={grid}>
                <label>{item.label}{item.required ? " *" : ""}
                  {item.kind === "reference"
                    ? <Select label={item.label} {...attrs} onChange={event => field(item.id, event.target.value)}>
                      <option value="">Choose a {item.target}</option>
                      {sheets.filter(sheet => sheet.type === item.target).map(sheet =>
                        <option key={sheet.id} value={sheet.id}>{sheet.name}{sheet.retired ? " (retired)" : ""}</option>)}
                    </Select>
                    : item.kind === "number"
                    ? <Input type="number" step="any" min={-1e9} max={1e9} {...attrs}
                      onChange={event => field(item.id, event.target.value ? event.target.valueAsNumber : "")} />
                    : <Textarea maxLength={2000} {...attrs} onChange={event => field(item.id, event.target.value)} />}
                </label>
                {target && value !== "" && <Link to={"/w/" + worldId + "/" + route + "/" + value}>Open linked {target}</Link>}
              </div>;
            })}
          </fieldset>)}
          {draft.record && <Checkbox label="Retired" checked={entry.retired} onChange={event => update({ retired: event.target.checked })} />}
          <Button type="submit" variant="primary" disabled={busy}>Create proposal</Button>
          <Button disabled={busy} onClick={() => { edit(undefined); say(""); }}>Back to library</Button>
        </form> : library && <>
          {!library.types.length && <p>Install a sheet pack in <Link to="/settings/extensions">Extensions</Link> to create or edit sheets.</p>}
          {library.types.map(descriptor => <Button key={descriptor.type} disabled={busy} onClick={() =>
            edit({ descriptor, entry: { title: "", values: [], retired: false } })}>
            New {descriptor.schema.label} · {descriptor.type}</Button>)}
          <Input type="search" aria-label="Find custom sheets" placeholder="Name, field or linked ID" value={query}
            onChange={event => search(event.target.value)} />
          {!results?.length && <p>{query ? "No matching sheets." : "No custom sheets yet."}</p>}
          {results?.map(record => {
            const descriptor = library.types.find(row => row.type === record.type);
            const start = (entry: SheetEntry) => descriptor && edit({ descriptor, record, entry });
            return <section key={record.id} style={grid}>
              <h3>{record.title}</h3>
              <small>{record.type} · {record.version}</small>
              <p style={{ whiteSpace: "pre-wrap" }}>{record.text}</p>
              {record.entry ? <>
                <Button onClick={() => start(record.entry!)}>Edit {record.title}</Button>
                {!!record.history?.length && <details><summary>History</summary>
                  {record.history.map((prior, index) => <p key={index}>
                    <Button onClick={() => start(prior)}>Restore v{index + 1} · {prior.title}</Button>
                  </p>)}
                </details>}
              </> : <p>Read only. Enable the exact pack version above to edit this sheet.</p>}
            </section>;
          })}
        </>}
      </div>
    </EditorDialog>
  </>;
}
