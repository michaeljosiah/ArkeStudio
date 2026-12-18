import { useState } from "react";
import type { ListeningCommand, ListeningProgress } from "@arke-studio/contracts";
import { Button } from "../components/ui.js";
import { useStoreSelector } from "../lib/store.js";
import { isRemoteSession } from "../lib/remote-session.js";

type Source = Pick<ListeningCommand, "worldId" | "productionId" | "chapterId" | "hash">;

export function ChapterWorkflows({ source, ready }: { source: Source; ready: boolean }) {
  const catalogue = useStoreSelector(state => state.state?.app.extensions);
  const manage = typeof window !== "undefined" && !isRemoteSession() ? window.arke?.extensions : undefined;
  if (!manage || catalogue?.status !== "ready") return null;
  return <>{catalogue.packages.map(pack => {
    if ("problem" in pack || !pack.enabled || !pack.workflows?.length) return null;
    const item = pack.workflows[0]!;
    return <ListeningPanel key={[source.worldId, source.productionId, source.chapterId, source.hash, pack.id, pack.revision].join("/")}
      manage={manage} ready={ready} label={item.label} target={{ ...source, id: pack.id,
        workflow: item.id, revision: pack.revision, kind: "listening-copy" }} />;
  })}</>;
}

function ListeningPanel({ target, manage, label, ready }: {
  target: Omit<ListeningCommand, "action">;
  manage: NonNullable<NonNullable<Window["arke"]>["extensions"]>;
  label: string;
  ready: boolean;
}) {
  const [progress, set] = useState<ListeningProgress>();
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  async function advance(action: ListeningCommand["action"]) {
    if (busy || !ready) return;
    wait(true);
    fail("");
    try {
      const reply = await manage({ ...target, action, run: progress?.run });
      if (reply.status === "listening-copy") set(reply);
      if (reply.status === "failed") fail(reply.reason);
    } catch { fail("Check Activity and resume to see the last saved step."); }
    finally { wait(false); }
  }
  const phase = progress?.phase;
  const fresh = phase === "ready" || phase === "stale" || phase === "completed" || phase === "cancelled";
  return <details className="fy-ch__band">
    <summary>{label} · {target.id}</summary>
    <div style={{ display: "grid", gap: 8, overflowWrap: "anywhere" }}>
      <ol>
        <li>Review this saved chapter and its word count.</li>
        <li>Use the book’s narrator. Studio asks before paid reads and voice uploads. Free reads can start immediately.</li>
        <li>Listen, then export MP3 files to this world’s exports folder.</li>
      </ol>
      {!ready && <p>Finish saving before continuing.</p>}
      {progress && <p role="status">{progress.detail} {progress.output}</p>}
      {error && <p role="alert">{error}</p>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <Button disabled={!ready || busy} onClick={() => void advance("inspect")}>{phase ? "Resume" : "Check saved chapter"}</Button>
        {fresh && <Button disabled={!ready || busy} onClick={() => void advance("review")}>Approve chapter for review</Button>}
        {phase === "reviewed" && <Button disabled={!ready || busy}
          onClick={() => void advance("narrate")}>Request narration</Button>}
        {phase === "listenable" && <Button disabled={!ready || busy} onClick={() => void advance("export")}>Export this chapter</Button>}
        {phase && !fresh && <Button disabled={!ready || busy} onClick={() => void advance("cancel")}>Cancel workflow</Button>}
      </div>
    </div>
  </details>;
}
