import type { Editor } from "@tiptap/core";
import { useEffect, useRef, useState } from "react";
import type { ScriptBlock } from "@arke-studio/contracts";
import { RichMarkdownEditor } from "../../components/editor/rich-markdown-editor.js";
import { describeRichModeRefusal } from "../../components/editor/rich-mode.js";
import { documentMarkdown, serializeMarkdown } from "../../components/editor/round-trip.js";
import { Button } from "../../components/ui.js";
import type { SceneWriter } from "./scene-writer.js";

type Draft = { version: number; original: ScriptBlock; text: string };

// Unsaved words survive closing coverage or navigating away in this window. Never send on unmount.
const drafts = new Map<string, Draft>();

export function ScoreWords({ address, block, shotId, version, write, refusalVersion }: {
  address: string;
  block: ScriptBlock;
  shotId: string;
  version: number;
  write: SceneWriter["write"] | undefined;
  refusalVersion: number;
}) {
  const [draft, setDraft] = useState(() => drafts.get(address));
  const live = useRef(draft);
  const editor = useRef<Editor | null>(null);
  const [sent, setSent] = useState<number | "refused" | "unfinished">();
  const [source, setSource] = useState(() => draft ? needsSource(draft.text) : false);
  const close = () => {
    live.current = undefined;
    drafts.delete(address);
    setDraft(undefined);
    setSent(undefined);
  };
  const stale = draft && draft.version !== version;
  useEffect(() => {
    if (stale && draft.text === block.text && draft.original.kind === block.kind && draft.original.speaker === block.speaker) close();
  }, [stale, draft, block]);

  if (!draft) return <Button size="sm" variant="ghost" disabled={!write} onClick={() => {
    live.current = { version, original: block, text: block.text };
    setDraft(live.current);
    setSource(needsSource(block.text));
  }}>Edit {block.kind}</Button>;

  const pending = sent === refusalVersion && !stale;
  const change = (text: string) => {
    if (!live.current) return;
    const next = { ...live.current, text };
    live.current = next;
    if (text === next.original.text) drafts.delete(address);
    else drafts.set(address, next);
    setDraft(next);
    setSent(undefined);
  };
  const label = block.kind === "action" ? "Action" : "Dialogue";
  const problem = (text: string) => !text.trim() ? "Keep some words on this line."
    : text.length > 16_000 ? "Keep the line within 16,000 characters."
      : text.trim() !== text ? "Remove the spaces or blank lines at the ends before saving." : null;
  const save = () => {
    const current = live.current;
    if (!current || pending || current.version !== version || current.text === block.text || problem(current.text)) return;
    // An unfinished Markdown block can leave the last valid words behind the visible edit.
    if (editor.current && serializeMarkdown(current.text) !== documentMarkdown(editor.current)) {
      setSent("unfinished");
      return;
    }
    const accepted = write?.({ kind: "set-beat-line", shotId, blockId: block.id, text: current.text,
      ...(block.speaker ? { speaker: block.speaker } : {}) });
    setSent(accepted ? refusalVersion : "refused");
  };
  return <section className="fy-score__words-editor" aria-label={`Edit ${block.kind}`}>
    {source
      ? <textarea className="fy-direction__source" rows={4} aria-label={label} value={draft.text} readOnly={pending}
          onChange={event => change(event.currentTarget.value)} />
      : <RichMarkdownEditor ariaLabel={label} value={draft.text} onChange={change} readOnly={pending} immediate
          onEditor={instance => { editor.current = instance; }} />}
    {stale ? <p role="status">The scene changed. Copy any words you need before discarding this draft.</p>
      : <p role="status">{problem(draft.text) ?? (sent === "unfinished" ? "Finish the current block before saving."
        : sent !== undefined && !pending ? "The line was not saved. Your draft is here."
        : pending ? "Saving…" : "Review the linked shots after a rewrite.")}</p>}
    <div>
      <Button size="sm" variant="outline" disabled={!write || pending || stale || !!problem(draft.text) || draft.text === block.text}
        onClick={save}>Save words</Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={close}>Discard draft</Button>
    </div>
  </section>;
}

function needsSource(text: string): boolean {
  return typeof document === "undefined" || typeof document.defaultView?.getSelection !== "function" || describeRichModeRefusal(text) !== null;
}
