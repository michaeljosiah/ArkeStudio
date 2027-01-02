import type { Editor } from "@tiptap/core";
import { useEffect, useRef, useState } from "react";
import { appendedBlockId, type ScriptBlock, type Shot } from "@arke-studio/contracts";
import { RichMarkdownEditor } from "../../components/editor/rich-markdown-editor.js";
import { describeRichModeRefusal } from "../../components/editor/rich-mode.js";
import { documentMarkdown, serializeMarkdown } from "../../components/editor/round-trip.js";
import { Button, Select } from "../../components/ui.js";
import type { SceneWriter } from "./scene-writer.js";

const LINK_LATER = "later";

type Entry = {
  sceneId: string;
  shots: readonly Shot[];
  characters: ReadonlyMap<string, string>;
  blocks: ReadonlyMap<string, ScriptBlock>;
};
type Draft = {
  version: number;
  kind: ScriptBlock["kind"];
  shotId: string;
  speaker: string;
  text: string;
  beforeAdd?: Set<string>;
  appendedId?: string;
};

// Unsaved words survive closing coverage or navigating away in this window. Never send on unmount.
const drafts = new Map<string, Draft>();

export function editLine(blockId: string, shotId: string | undefined, text: string, speaker?: string) {
  const words = { blockId, text, ...(speaker ? { speaker } : {}) };
  return shotId ? { kind: "set-beat-line" as const, shotId, ...words } : { kind: "edit-unlinked-block" as const, ...words };
}

export function ScoreWords({ address, block, shotId, add, version, write, refusalVersion }: {
  address: string;
  version: number;
  write: SceneWriter["write"] | undefined;
  refusalVersion: number;
} & ({ block: ScriptBlock; shotId: string | undefined; add?: never } | { add: Entry; block?: never; shotId?: never })) {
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
    if (!stale) return;
    const matches = (line: ScriptBlock | undefined) => line?.text === draft.text && line.kind === draft.kind &&
      (line.speaker ?? "") === draft.speaker;
    // The same words can occur twice. Confirm the new block itself or a new citation on the chosen shot.
    if (draft.appendedId && matches(add?.blocks.get(draft.appendedId))) return close();
    const before = draft.beforeAdd;
    if (matches(block) || (before && add?.shots.find(shot => shot.id === draft.shotId)?.covers?.some(
      link => !before.has(link.blockId) && matches(add.blocks.get(link.blockId))))) close();
  }, [stale, draft, block, add]);

  const begin = (kind: Draft["kind"]) => {
    live.current = { version, kind, shotId: add && !add.shots.length ? LINK_LATER : shotId ?? "",
      speaker: block?.speaker ?? "", text: block?.text ?? "" };
    setDraft(live.current);
    setSource(needsSource(live.current.text));
  };
  if (!draft) return add ? <>
    <Button size="sm" variant="ghost" disabled={!write || !add.characters.size} onClick={() => begin("dialogue")}>Add dialogue</Button>
    <Button size="sm" variant="ghost" disabled={!write} onClick={() => begin("action")}>Add action</Button>
    {!add.characters.size && <p className="fy-score__act">Add a character to write dialogue.</p>}
  </> : <Button size="sm" variant="ghost" disabled={!write} onClick={() => begin(block.kind)}>Edit {block.kind}</Button>;

  const pending = sent === refusalVersion && !stale;
  const change = (edit: Partial<Pick<Draft, "text" | "speaker" | "shotId">>) => {
    if (!live.current) return;
    const next = { ...live.current, ...edit };
    delete next.beforeAdd;
    delete next.appendedId;
    live.current = next;
    if (next.text === block?.text) drafts.delete(address);
    else drafts.set(address, next);
    setDraft(next);
    setSent(undefined);
  };
  const words = (text: string) => change({ text });
  const label = draft.kind === "action" ? "Action" : "Dialogue";
  const problem = ({ text, speaker, shotId, kind }: Draft) =>
    add && shotId !== LINK_LATER && !add.shots.some(shot => shot.id === shotId) ? "Choose a shot or link one later."
    : add && kind === "dialogue" && !add.characters.has(speaker) ? "Choose who speaks."
    : !text.trim() ? "Keep some words on this line."
    : text.length > 16_000 ? "Keep the line within 16,000 characters."
      : text.trim() !== text ? "Remove the spaces or blank lines at the ends before saving." : null;
  const save = () => {
    const current = live.current;
    if (!current || pending || current.version !== version || current.text === block?.text || problem(current)) return;
    // An unfinished Markdown block can leave the last valid words behind the visible edit.
    if (editor.current && serializeMarkdown(current.text) !== documentMarkdown(editor.current)) {
      setSent("unfinished");
      return;
    }
    const line = { text: current.text, ...(current.speaker ? { speaker: current.speaker } : {}) };
    const later = current.shotId === LINK_LATER;
    const accepted = write?.(block ? editLine(block.id, current.shotId, current.text, current.speaker)
      : later ? { kind: "append-script-block", ...line }
      : { kind: "set-beat-line", shotId: current.shotId, ...line });
    if (accepted && add) {
      live.current = later
        ? { ...current, appendedId: appendedBlockId(add.sceneId, version, add.blocks.size, line.text, line.speaker) }
        : { ...current, beforeAdd: new Set(add.blocks.keys()) };
      drafts.set(address, live.current);
      setDraft(live.current);
    }
    setSent(accepted ? refusalVersion : "refused");
  };
  return <section className="fy-score__words-editor" aria-label={`${add ? "Add" : "Edit"} ${draft.kind}`}>
    {add && <>
      {!add.blocks.size && <p>Read will show your screenplay. Shot descriptions stay on the Storyboard. The Cut stays as it is.</p>}
      {add.shots.length > 0 && <label>Shot for this line
        <Select label="Shot for this line" value={draft.shotId} disabled={pending || stale}
          onChange={event => change({ shotId: event.currentTarget.value })}>
          <option value="">Choose a shot…</option>
          <option value={LINK_LATER}>Link a shot later</option>
          {add.shots.map(shot => <option key={shot.id} value={shot.id}>Shot {shot.number} · {shot.title}</option>)}
        </Select>
      </label>}
      {draft.kind === "dialogue" && <label>Who speaks
        <Select label="Who speaks" value={draft.speaker} disabled={pending || stale}
          onChange={event => change({ speaker: event.currentTarget.value })}>
          <option value="">Choose a character…</option>
          {[...add.characters].map(([id, name]) => <option key={id} value={id}>{name} · @{id}</option>)}
        </Select>
      </label>}
    </>}
    {source
      ? <textarea className="fy-direction__source" rows={4} aria-label={label} value={draft.text} readOnly={pending}
          onChange={event => words(event.currentTarget.value)} />
      : <RichMarkdownEditor ariaLabel={label} value={draft.text} onChange={words} readOnly={pending} immediate
          onEditor={instance => { editor.current = instance; }} />}
    {stale ? <p role="status">The scene changed. Copy any words you need before discarding this draft.</p>
      : <p role="status">{problem(draft) ?? (sent === "unfinished" ? "Finish the current block before saving."
        : sent !== undefined && !pending ? "The line was not saved. Your draft is here."
        : pending ? "Saving…" : add && draft.shotId !== LINK_LATER ? "Save to link these words to the shot."
        : shotId ? "Review the linked shots after a rewrite." : "You can link a shot later.")}</p>}
    <div>
      <Button size="sm" variant="outline" disabled={!write || pending || stale || !!problem(draft) || draft.text === block?.text}
        onClick={save}>Save words</Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={close}>Discard draft</Button>
    </div>
  </section>;
}

function needsSource(text: string): boolean {
  return typeof document === "undefined" || typeof document.defaultView?.getSelection !== "function" || describeRichModeRefusal(text) !== null;
}
