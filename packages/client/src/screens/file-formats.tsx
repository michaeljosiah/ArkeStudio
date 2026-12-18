import { useEffect, useRef, useState } from "react";
import type { ChapterSummary, ExtensionCatalogue, ExtensionReply, FormatPreview } from "@arke-studio/contracts";
import { PageSheet } from "../components/page-sheet.js";
import { Button } from "../components/ui.js";
import { isRemoteSession } from "../lib/remote-session.js";
import { useStoreSelector } from "../lib/store.js";

export function formatItems(catalogue?: ExtensionCatalogue) {
  if (catalogue?.status !== "ready") return [];
  return catalogue.packages.flatMap(pack => "enabled" in pack && pack.enabled
    ? (pack.formats ?? []).map(format => ({ key: pack.id + "/" + format.id, format,
      id: pack.id, revision: pack.revision })) : []);
}

type Props = { worldId: string; productionId: string; chapters: ChapterSummary[] };
type Manage = NonNullable<NonNullable<Window["arke"]>["extensions"]>;

export function FileFormats(props: Props) {
  const catalogue = useStoreSelector(s => s.state?.app.extensions);
  const manage = typeof window !== "undefined" && !isRemoteSession() ? window.arke?.extensions : undefined;
  const items = formatItems(catalogue);
  if (!manage || !catalogue || !items.length) return null;
  return <Chooser key={[catalogue.revision, props.worldId, props.productionId].join("/")}
    {...props} manage={manage} items={items} />;
}

function Chooser({ worldId, productionId, chapters, manage, items }: Props & {
  manage: Manage; items: ReturnType<typeof formatItems>;
}) {
  const [open, setOpen] = useState(false);
  const [key, choose] = useState("");
  const [selected, select] = useState<string[]>([]);
  const [preview, show] = useState<FormatPreview>();
  const [message, say] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef<string | null>(null);
  const item = items.find(choice => choice.key === key);
  const html = item?.format.target === "html-reading-v1";

  useEffect(() => () => {
    if (active.current) void manage({ kind: "cancel-format", request: active.current }).catch(() => {});
    active.current = null;
  }, [manage]);

  function reset() {
    if (active.current) void manage({ kind: "cancel-format", request: active.current }).catch(() => {});
    active.current = null;
    show(undefined);
    setBusy(false);
    say("");
  }

  async function run() {
    if (!item || busy) return;
    const request = active.current ?? crypto.randomUUID();
    active.current = request;
    setBusy(true);
    say(preview ? "Waiting for confirmation…" : "Preparing preview…");
    const timer = setInterval(async () => {
      const result = await manage({ kind: "format-progress", request }).catch(() => null);
      if (active.current === request && result?.status === "format-progress" && result.bytes)
        say(result.bytes.toLocaleString() + " bytes written");
    }, 400);
    let reply: ExtensionReply;
    try {
      reply = preview ? await manage({ kind: "accept-format", request })
        : await manage({ kind: "preview-format", request, worldId, productionId, format: item.format.id,
          id: item.id, revision: item.revision,
          chapters: html ? chapters.flatMap(c => c.hash && selected.includes(c.id) ? [{ id: c.id, hash: c.hash }] : []) : [] });
    } catch { reply = { status: "failed", reason: "Studio could not finish the request." }; }
    finally { clearInterval(timer); }
    if (request !== active.current) return;
    setBusy(false);
    if (reply.status === "format-preview") {
      show(reply);
      say("");
    } else {
      active.current = null;
      show(undefined);
      say(reply.status === "failed" ? reply.reason : reply.status === "format-done" ? reply.message : "Cancelled.");
    }
  }

  return <>
    <Button onClick={() => setOpen(true)}>File formats</Button>
    <PageSheet title="File formats" open={open} onClose={() => { reset(); setOpen(false); }}
      footer={<>
        {(busy || preview) && <Button onClick={reset}>Cancel</Button>}
        <Button disabled={busy || !item || (html && !selected.length)} onClick={() => void run()}>
          {preview?.action ?? "Preview"}
        </Button>
      </>}>
      <div style={{ display: "grid", gap: 12, padding: 16, overflowWrap: "anywhere" }}>
        <label>Format
          <select style={{ display: "block", width: "100%" }} value={key} disabled={busy || !!preview}
            onChange={e => { choose(e.target.value); say(""); }}>
            <option value="">Choose a format</option>
            {items.map(choice => <option key={choice.key} value={choice.key}>{choice.format.title} · {choice.key}</option>)}
          </select>
        </label>
        {html && !preview && <fieldset disabled={busy}>
          <legend>Choose up to 32 saved chapters</legend>
          {chapters.map(c => <label key={c.file} style={{ display: "block" }}>
            <input type="checkbox" checked={selected.includes(c.id)}
              disabled={!c.hash || (selected.length >= 32 && !selected.includes(c.id))}
              onChange={e => select(e.target.checked ? [...selected, c.id] : selected.filter(id => id !== c.id))} />
            {c.title}
          </label>)}
        </fieldset>}
        {preview && <>
          <p style={{ whiteSpace: "pre-wrap" }}>{preview.summary}</p>
          {preview.audio && <Listen audio={preview.audio} />}
          {preview.drafts?.map((draft, index) => <details key={index}>
            <summary>{draft.title} · {draft.words} words</summary>
            <p style={{ whiteSpace: "pre-wrap" }}>{draft.body}</p>
          </details>)}
        </>}
        <p role="status">{message}</p>
      </div>
    </PageSheet>
  </>;
}

function Listen({ audio }: { audio: string }) {
  const context = useRef<AudioContext | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => { void context.current?.close(); }, []);
  async function play() {
    try {
      void context.current?.close();
      const ctx = context.current = new AudioContext();
      const source = ctx.createBufferSource();
      const bytes = Uint8Array.from(atob(audio), c => c.charCodeAt(0));
      source.buffer = await ctx.decodeAudioData(bytes.buffer);
      source.connect(ctx.destination);
      source.start();
    } catch { setFailed(true); }
  }
  return <Button onClick={() => void play()}>{failed ? "Retry audio preview" : "Play up to 2 seconds"}</Button>;
}
