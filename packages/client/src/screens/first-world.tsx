import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { ulid } from "@arke-studio/contracts";
import { ArrowRight, Folder } from "../components/icons.js";
import { Button, Input } from "../components/ui.js";
import { createWorld, genesisDiscard, loadGenesisDraft, useSampleWorld, useStoreSelector } from "../lib/store.js";

/** Turn 304b. Use the existing form handoff. Its reserved world ID survives a lost reply. */
export function useFirstWorld(importing: boolean) {
  const connected = useStoreSelector(store => store.connection === "open" && !!store.state);
  const workspace = useStoreSelector(store => store.state?.app.onboarding?.workspace);
  const navigate = useNavigate();
  const sample = useSampleWorld();
  const [name, setName] = useState("");
  const [id, setId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const result = useStoreSelector(store => id ? store.genesis[id] : undefined);
  const submitted = useRef(false);
  const previous = useRef(result);
  const interrupted = useRef(false);
  const locked = pending || importing || sample?.installing === true;
  const destination = workspace?.path.replace(/[\\/]+$/, "");
  const canCreate = connected && !locked && name.trim().length > 0;

  function submit() {
    if (!canCreate || submitted.current) return;
    const genesisId = id ?? `gen-${ulid().toLowerCase()}`;
    previous.current = result;
    submitted.current = true;
    setId(genesisId);
    setPending(true);
    setError(null);
    createWorld({ name: name.trim(), genesisId });
  }

  useEffect(() => {
    if (!id || !pending) return;
    if (!connected) { interrupted.current = true; return; }
    if (interrupted.current) {
      interrupted.current = false;
      loadGenesisDraft(id);
    }
  }, [id, pending, connected]);
  useEffect(() => {
    if (!id || !pending || !submitted.current || !result || result === previous.current) return;
    if (result.formHandoff === "completed" && result.worldId) {
      submitted.current = false;
      genesisDiscard(id);
      navigate(`/w/${result.worldId}`, { replace: true, state: { firstWorldId: result.worldId } });
    } else if (result.status === "failed" || (result.status === "completed" && !result.worldId)) {
      submitted.current = false;
      setPending(false);
      setError(result.detail ?? "Arke could not confirm this save. Try again with the same draft.");
    }
  }, [id, pending, result, navigate]);

  const form = <form className="fy-createcard fy-world-name" aria-label="Create a world"
    onSubmit={event => { event.preventDefault(); submit(); }}>
    <label htmlFor="first-world-name">Name your world</label>
    <Input id="first-world-name" required maxLength={200} placeholder="World name" autoComplete="off"
      value={name} disabled={locked} onInput={event => setName(event.currentTarget.value)} />
    <small><Folder size={15} />{destination ? `${destination}${destination.includes("\\") ? "\\" : "/"}worlds` : "Your Arke folder"}</small>
    {error && <p role="alert">{error}</p>}
    {!connected && <p role="status">Reconnecting to your studio…</p>}
    <div className="fy-world-name__actions">
      {pending && id ? <Button type="button" variant="ghost" disabled={!connected} onClick={() => loadGenesisDraft(id)}>Check save</Button>
        : <Button type="button" variant="ghost" disabled={locked} onClick={() => navigate("/worlds/new", { state: { firstWorldName: name } })}>Add story details</Button>}
      <Button type="submit" variant="primary" disabled={!canCreate}>{pending ? "Creating…" : "Create"} <ArrowRight size={16} /></Button>
    </div>
  </form>;
  return { pending, form };
}
