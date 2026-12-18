import { useEffect, useRef, useState } from "react";
import type { WritingCommand, WritingProgress, WritingRuntime } from "@arke-studio/contracts";
import { Button } from "../components/ui.js";
import { isRemoteSession } from "../lib/remote-session.js";
import { useStoreSelector } from "../lib/store.js";

type Manage = NonNullable<NonNullable<Window["arke"]>["extensions"]>;
type Target = { manage: Manage; id: string; revision: string; item: WritingRuntime };

export function WritingSettings({ manage, id, revision, item }: Target) {
  const [status, show] = useState("Checking…");
  const [busy, wait] = useState(false);
  async function check(action: "pair" | "status" | "disconnect") {
    wait(true);
    try {
      const reply = await manage({ kind: "writing-bridge", action, id, revision, runtime: item.id });
      show(reply.status === "writing-bridge" && reply.phase === "paired" ? "Paired for one review"
        : reply.status === "failed" ? reply.reason : "Not paired");
    } catch { show("Check the runtime and pair again."); }
    finally { wait(false); }
  }
  useEffect(() => { void check("status"); }, [id, revision, item.id]);
  return <section>
    <strong>{item.label} · {item.model} · chapter review</strong>
    <p>Start the trusted local runtime and copy its one-use pairing code. Pairing expires in five minutes.</p>
    <p role="status">{status}</p>
    <Button disabled={busy} onClick={() => void check("pair")}>Pair from clipboard</Button>
    <Button disabled={busy} onClick={() => void check("status")}>Check connection</Button>
    <Button disabled={busy} onClick={() => void check("disconnect")}>Disconnect runtime</Button>
  </section>;
}

type Source = NonNullable<WritingCommand["source"]>;
export function ChapterWriters({ source, ready }: { source: Source; ready: boolean }) {
  const catalogue = useStoreSelector(state => state.state?.app.extensions);
  const manage = typeof window !== "undefined" && !isRemoteSession() ? window.arke?.extensions : undefined;
  if (!manage || !ready || catalogue?.status !== "ready") return null;
  return <>{catalogue.packages.map(pack => {
    if ("problem" in pack || !pack.enabled || !pack.writing) return null;
    return <ChapterWriter key={[source.worldId, source.productionId, source.chapterId, source.hash, pack.id, pack.revision].join("/")}
      manage={manage} id={pack.id} item={pack.writing} revision={pack.revision} source={source} />;
  })}</>;
}

function ChapterWriter({ source, manage, id, revision, item }: Target & { source: Source }) {
  const [progress, show] = useState<WritingProgress>();
  const [notice, say] = useState("");
  const active = useRef<string | null>(null);
  const [busy, wait] = useState(false);
  const target = { kind: "writing-bridge" as const, id, revision, runtime: item.id };
  function cancel() {
    const request = active.current;
    active.current = null;
    if (request) void manage({ ...target, request, action: "cancel" }).catch(() => undefined);
  }
  useEffect(() => cancel, [id, revision, item.id]);
  async function review() {
    const request = crypto.randomUUID();
    active.current = request;
    wait(true);
    say("Waiting for approval…");
    show(undefined);
    try {
      let reply = await manage({ ...target, action: "review", source, request });
      while (active.current === request && reply.status === "writing-bridge" && reply.phase === "reviewing") {
        say("Reviewing the saved chapter…");
        show(reply);
        await new Promise(resolve => setTimeout(resolve, 150));
        if (active.current === request) reply = await manage({ ...target, action: "poll", request });
      }
      if (active.current !== request) {
        void manage({ ...target, request, action: "cancel" }).catch(() => undefined);
        return;
      }
      if (reply.status === "writing-bridge" && reply.phase === "complete") {
        show(reply);
        say("Review complete. Pair again for another review.");
      } else {
        show(undefined);
        say(reply.status === "failed" ? reply.reason : "Review cancelled.");
      }
    } catch {
      if (active.current === request) { cancel(); show(undefined); say("Connection lost. Pair again in Extensions."); wait(false); }
    } finally {
      if (active.current === request) { active.current = null; wait(false); }
    }
  }
  return <section className="fy-ch__band">
    <Button disabled={busy} onClick={() => void review()}>Review with {item.label}</Button>
    {busy && <Button onClick={() => { cancel(); wait(false); show(undefined); say("Review cancelled."); }}>Stop review</Button>}
    <p role="status">{notice}</p>
    {progress?.text && <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{progress.text}</p>}
    {progress?.usage && <small>Reported tokens · {progress.usage.input} in · {progress.usage.output} out</small>}
  </section>;
}
